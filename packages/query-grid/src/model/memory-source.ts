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
import { validateCellValue } from "./cell-validate.ts";
import {
  isLaneEdit,
  isTransitionAllowed,
  listEditableFields,
  sameCellValue,
  toEditKey,
  type CellEdit,
  type EditFailure,
} from "./edits.ts";
import { DEFAULT_LIMITS } from "./limits.ts";
import { createRowMatcher } from "./match-row.ts";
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

export function filterRows(
  def: BaseGridDef,
  rows: GridRow[],
  query: QueryState,
  searchFields: string[] = [],
): GridRow[] {
  return rows.filter(createRowMatcher(def, query, searchFields));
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
  const grouped = new Map<string, GridRow[]>();
  for (const row of rows) {
    const value = toGroupValue(field, row[key] === "" ? null : row[key]);
    if (value === null) {
      continue;
    }
    const members = grouped.get(value) ?? [];
    members.push(row);
    grouped.set(value, members);
  }
  const listed = [...grouped].map(([value, members]): GroupHeader => {
    const sums = emptySums(totals);
    for (const row of members) {
      addToSums(sums, totals, row);
    }
    const header: GroupHeader = {
      value,
      label: labelField ? String(members[0][labelField] ?? value) : null,
      count: members.length,
      capped: false,
      sums,
    };
    return rest.length === 0
      ? header
      : {
          ...header,
          children: listMemoryGroups(def, totals, rest, members).slice(
            0,
            GROUP_LIMIT,
          ),
        };
  });
  return sortGroups(def, key, listed);
}

interface Selection {
  source: GridRow[];
  query: QueryState;
  rows: GridRow[];
}

export interface MemorySourceOptions {
  editable?: string[];
  editLimit?: number;
}

function validateEdit(
  def: BaseGridDef,
  editable: string[],
  transitions: [string, string][],
  row: GridRow | undefined,
  edit: CellEdit,
): EditFailure | null {
  const { id, field: key, value } = edit;
  const refuse = (code: string, extra: Partial<EditFailure> = {}) => ({
    id,
    field: key,
    code,
    params: { field: key },
    ...extra,
  });
  const field = getField(def, key);
  if (!field || !editable.includes(key)) {
    return refuse("not_editable");
  }
  if (!row) {
    return refuse("unknown_row");
  }
  const problem = validateCellValue(field, value);
  if (problem) {
    return { id, field: key, ...problem };
  }
  const current = row[key] ?? null;
  if (!sameCellValue(field, current, edit.expected)) {
    return refuse("conflict", { current });
  }
  if (
    isLaneEdit(def, key) &&
    !isTransitionAllowed(transitions, current, value)
  ) {
    return {
      ...refuse("transition_refused"),
      params: { field: key, to: String(value) },
    };
  }
  return null;
}

export function createMemorySource(
  def: BaseGridDef,
  initialRows: GridRow[],
  options: MemorySourceOptions = {},
): DataSource {
  const editable = listEditableFields(def, options.editable ?? []);
  const editLimit = options.editLimit ?? DEFAULT_LIMITS.editLimit;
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
    fetchLimits: async () =>
      editable.length === 0
        ? null
        : {
            ...DEFAULT_LIMITS,
            exportLimit: rows.length,
            editLimit,
            editable,
          },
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
    saveEdits: async (edits) => {
      if (edits.length > editLimit) {
        throw new SourceError("too_many_edits", { max: editLimit });
      }
      const cells = new Set(
        edits.map((edit) => toEditKey(edit.id, edit.field)),
      );
      if (cells.size !== edits.length) {
        throw new SourceError("invalid_value", { field: "edits" });
      }
      const byId = new Map(rows.map((row) => [readRowKey(def, row), row]));
      const transitions = listAllTransitions(def);
      const failures = edits.flatMap(
        (edit) =>
          validateEdit(def, editable, transitions, byId.get(edit.id), edit) ??
          [],
      );
      if (failures.length > 0) {
        return { saved: false, failures };
      }
      const changed = new Map<string, GridRow>();
      for (const edit of edits) {
        const current = changed.get(edit.id) ?? byId.get(edit.id);
        if (current) {
          changed.set(edit.id, { ...current, [edit.field]: edit.value });
        }
      }
      rows = rows.map((row) => changed.get(readRowKey(def, row)) ?? row);
      return { saved: true };
    },
    matchesRow: (query, row) => createRowMatcher(def, query, searchFields)(row),
  });
}
