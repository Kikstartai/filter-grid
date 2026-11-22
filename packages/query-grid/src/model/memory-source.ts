import { encodeCsv, listExportFields } from "./csv.ts";
import type { DataSource, GroupHeader } from "./data-source.ts";
import {
  getField,
  getLaneField,
  getReorderField,
  listAggregateBy,
  listSearchFields,
  listTotalFields,
  type BaseFieldDef,
  type FieldOption,
  type BaseGridDef,
  type GridRow,
  readRowKey,
  resolveKeyField,
} from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import { createFilterTest } from "./filter-values.ts";
import { GROUP_LIMIT, sortGroups, toGroupValue } from "./groups.ts";
import {
  hasFilterOps,
  hasValidSort,
  isCombineOr,
  isGroupShape,
  listGroupFields,
} from "./indexes.ts";
import { sameFilters } from "./load.ts";
import { isLiteralOp, listFieldOps, resolveFieldKind } from "./operators.ts";
import { SourceError } from "./problems.ts";
import { withLiteralFilters } from "./literal-filters.ts";
import { numberRows, reorderRows } from "./reorder.ts";
import { sortRows } from "./sort-rows.ts";

const OPTION_LIMIT = 50;

export function memoryCapabilities(def: BaseGridDef): DataSourceCapabilities {
  const aggregateBy = listAggregateBy(def);
  const searchFields = listSearchFields(def);
  const filterOps = Object.fromEntries(
    def.fields.map((field) => [
      field.key,
      listFieldOps(field).filter((op) => !isLiteralOp(field, op)),
    ]),
  );
  const valueFields = def.fields
    .filter((field) => {
      const kind = resolveFieldKind(field);
      return kind === "choice" || kind === "text";
    })
    .map((field) => field.key);
  const groupFields = listGroupFields(def.fields, valueFields);
  const thenByFields = def.fields.map((field) => field.key);
  const reorder = getReorderField(def);
  const sortFields = reorder ? [...thenByFields, reorder.key] : thenByFields;
  return {
    holdsAllRows: true,
    searchIsOrdered: true,
    narrowLimited: false,
    combineOr: true,
    isNarrowed: () => false,
    narrowBasis: () => "",
    filterOps,
    groupFields,
    subgroupFields: groupFields,
    canRun: (query) =>
      hasValidSort(query, thenByFields) &&
      (query.group.length === 0 ||
        (!isCombineOr(query) &&
          isGroupShape(query.group) &&
          query.group.every((key) => groupFields.includes(key)))) &&
      hasFilterOps(filterOps, query) &&
      (query.search === null || searchFields.length > 0) &&
      sortFields.includes(query.sort[0].field),
    sortFields,
    thenByFields,
    sortOrders: [],
    searchFields,
    isFacetCountExact: (_query, field) => aggregateBy.includes(field),
  };
}

function matchesSearch(
  row: GridRow,
  fields: string[],
  needle: string,
): boolean {
  return fields
    .map((key) => String(row[key] ?? ""))
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

type RowTest = (row: GridRow) => boolean;

function listRowTests(def: BaseGridDef, query: QueryState): RowTest[] {
  return query.filters.map((filter) => {
    const field = getField(def, filter.field);
    if (!field) {
      return () => false;
    }
    const test = createFilterTest(field, filter);
    return (row) => test(row[filter.field]);
  });
}

export function filterRows(
  def: BaseGridDef,
  rows: GridRow[],
  query: QueryState,
  searchFields: string[] = [],
): GridRow[] {
  const tests = listRowTests(def, query);
  const or = isCombineOr(query);
  const needle = query.search?.trim().toLowerCase() ?? null;
  return rows.filter(
    (row) =>
      (or
        ? tests.some((test) => test(row))
        : tests.every((test) => test(row))) &&
      (needle === null || matchesSearch(row, searchFields, needle)),
  );
}

function listLookupOptions(
  field: BaseFieldDef,
  rows: GridRow[],
): FieldOption[] {
  if (field.options) {
    return field.options;
  }
  const labelField = field.lookup?.labelField ?? field.key;
  const labels = new Map<string, string>();
  for (const row of rows) {
    const value = row[field.key];
    if (Array.isArray(value)) {
      value.forEach((item) => labels.set(item, item));
      continue;
    }
    if (value !== null && value !== undefined) {
      labels.set(String(value), String(row[labelField] ?? value));
    }
  }
  return [...labels].map(([value, label]) => ({ value, label }));
}

function listAllTransitions(def: BaseGridDef): [string, string][] {
  const values = (getLaneField(def)?.options ?? []).map(
    (option) => option.value,
  );
  return values.flatMap((from) =>
    values
      .filter((to) => to !== from)
      .map((to): [string, string] => [from, to]),
  );
}

interface FacetTally {
  field: string;
  value: string;
  count: number;
  sums: Record<string, number>;
}

function emptySums(fields: string[]): Record<string, number> {
  return Object.fromEntries(fields.map((field) => [field, 0]));
}

function addToSums(
  sums: Record<string, number>,
  fields: string[],
  row: GridRow,
): void {
  for (const field of fields) {
    sums[field] += Number(row[field] ?? 0);
  }
}

// The in-memory filters take an empty text as blank, so its row is counted in the blank group the group query opens.
function listMemoryGroups(
  def: BaseGridDef,
  totals: string[],
  group: string[],
  rows: GridRow[],
): GroupHeader[] {
  const [key, ...rest] = group;
  if (key === undefined) {
    return [];
  }
  const field = getField(def, key);
  const labelField = field?.lookup?.labelField;
  const headers = new Map<string, { header: GroupHeader; rows: GridRow[] }>();
  for (const row of rows) {
    const value = toGroupValue(field, row[key] === "" ? null : row[key]);
    if (value === null) {
      continue;
    }
    const known = headers.get(value) ?? {
      header: {
        value,
        label: labelField ? String(row[labelField] ?? value) : null,
        count: 0,
        capped: false,
        sums: emptySums(totals),
      },
      rows: [],
    };
    known.header.count += 1;
    addToSums(known.header.sums ?? {}, totals, row);
    known.rows.push(row);
    headers.set(value, known);
  }
  const listed = [...headers.values()].map(({ header, rows: grouped }) =>
    rest.length === 0
      ? header
      : {
          ...header,
          children: listMemoryGroups(def, totals, rest, grouped).slice(
            0,
            GROUP_LIMIT,
          ),
        },
  );
  return sortGroups(def, key, listed);
}

interface Selection {
  source: GridRow[];
  query: QueryState;
  rows: GridRow[];
}

export function createMemorySource(
  def: BaseGridDef,
  initialRows: GridRow[],
): DataSource {
  const reorderField = getReorderField(def)?.key;
  let rows =
    reorderField === undefined
      ? initialRows
      : numberRows(reorderField, resolveKeyField(def), initialRows);
  let selected: Selection | null = null;
  const searchFields = listSearchFields(def);
  const totals = listTotalFields(def).map((field) => field.key);
  const matching = (query: QueryState) =>
    filterRows(def, rows, query, searchFields);
  const select = (query: QueryState) => {
    const fresh =
      selected !== null &&
      selected.source === rows &&
      selected.query.sort === query.sort &&
      sameFilters(selected.query, query);
    if (!fresh) {
      selected = {
        source: rows,
        query,
        rows: sortRows(def, matching(query), query.sort),
      };
    }
    return (selected as Selection).rows;
  };
  return withLiteralFilters(def, {
    capabilities: memoryCapabilities(def),
    fetchPage: async (query, limit) => {
      const offset = Number(query.cursor ?? 0) || 0;
      const found = select(query);
      const end = offset + limit;
      const hasNext = end < found.length;
      return {
        rows: found.slice(offset, end),
        nextCursor: hasNext ? String(end) : null,
        hasNext,
      };
    },
    fetchCount: async (query) => ({
      count: matching(query).length,
      capped: false,
      source: "exact",
    }),
    fetchTotals: async (query) => {
      const found = matching(query);
      const sums = emptySums(totals);
      for (const row of found) {
        addToSums(sums, totals, row);
      }
      return totals.map((field) => ({
        field,
        available: true,
        sum: sums[field],
        rows: found.length,
        source: "live",
      }));
    },
    fetchFacets: async (query) =>
      listAggregateBy(def).flatMap((key) => {
        const others = query.filters.filter((filter) => filter.field !== key);
        const tallies = new Map<string, FacetTally>();
        for (const row of matching({ ...query, filters: others })) {
          const value = String(row[key] ?? "");
          const tally = tallies.get(value) ?? {
            field: key,
            value,
            count: 0,
            sums: emptySums(totals),
          };
          tally.count += 1;
          addToSums(tally.sums, totals, row);
          tallies.set(value, tally);
        }
        return [...tallies.values()];
      }),
    fetchOptions: async (key, search) => {
      const field = getField(def, key);
      if (!field) {
        return [];
      }
      const all = listLookupOptions(field, rows);
      if (search.value !== undefined) {
        return all.filter((option) => option.value === search.value);
      }
      const needle = (search.query ?? "").trim().toLowerCase();
      return all
        .filter((option) => option.label.toLowerCase().includes(needle))
        .slice(0, OPTION_LIMIT);
    },
    fetchGroups: async (query) => {
      const groups = listMemoryGroups(
        def,
        totals,
        query.group,
        matching(query),
      );
      return {
        groups: groups.slice(0, GROUP_LIMIT),
        source: "live",
        truncated: groups.length > GROUP_LIMIT,
      };
    },
    fetchNarrowed: async () => null,
    fetchLimits: async () => null,
    fetchExport: async (query, request) =>
      encodeCsv(listExportFields(def, request.columns), select(query)),
    fetchTransitions: async () => listAllTransitions(def),
    changeLane: async (id, to) => {
      const key = def.laneField;
      const current = rows.find((row) => readRowKey(def, row) === id);
      if (!key || !current) {
        throw new SourceError("unknown_row", { id });
      }
      const updated: GridRow = { ...current, [key]: to };
      rows = rows.map((row) => (readRowKey(def, row) === id ? updated : row));
      return updated;
    },
    reorderRow: async (move) => {
      const field = reorderField;
      if (!field || !rows.some((row) => readRowKey(def, row) === move.id)) {
        throw new SourceError("unknown_row", { id: move.id });
      }
      const lane = def.laneField;
      const to = move.lane;
      const moved =
        to === undefined || lane === undefined
          ? rows
          : rows.map((row) =>
              readRowKey(def, row) === move.id ? { ...row, [lane]: to } : row,
            );
      const changed = reorderRows(field, resolveKeyField(def), moved, move);
      if (changed.length === 0) {
        throw new SourceError("unknown_row", {
          id: move.after ?? move.before ?? move.id,
        });
      }
      const byId = new Map(changed.map((row) => [readRowKey(def, row), row]));
      rows = moved.map((row) => byId.get(readRowKey(def, row)) ?? row);
      return changed;
    },
  });
}
