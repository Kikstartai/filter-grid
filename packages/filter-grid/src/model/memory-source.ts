import { encodeCsv, listExportFields } from "./csv.ts";
import type { DataSource, GroupHeader } from "./data-source.ts";
import {
  getField,
  getReorderField,
  listFacetFields,
  listSearchFields,
  validateSearchFields,
  listTotalFields,
  type BaseFieldDef,
  type FieldOption,
  type BaseGridDef,
  type GridRow,
  readRowKey,
  resolveKeyField,
} from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import {
  DEFAULT_EDIT_LIMIT,
  listEditableFields,
  sameCellValue,
  toEditFailure,
  validateCellEdit,
  validateEditBatch,
  type EditFailure,
} from "./edits.ts";
import { createRowMatch, createRowMatcher } from "./match-row.ts";
import { GROUP_LIMIT, sortGroups, toGroupValue } from "./groups.ts";
import { listAllTransitions } from "./board.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { ALL_FEATURES } from "./data-source.ts";
import { sameFilters } from "./load.ts";
import { SourceError } from "./problems.ts";
import { withLiteralFilters } from "./literal-filters.ts";
import { numberRows, reorderRows } from "./reorder.ts";
import { sortRows } from "./sort-rows.ts";

const OPTION_LIMIT = 50;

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
  timeZone?: string;
}

function createRowsSource(
  def: BaseGridDef,
  initialRows: GridRow[],
  options: MemorySourceOptions,
): DataSource {
  const editableSet = new Set(listEditableFields(def, options.editable ?? []));
  const editLimit = options.editLimit ?? DEFAULT_EDIT_LIMIT;
  const reorderField = getReorderField(def)?.key;
  let rows =
    reorderField === undefined
      ? initialRows
      : numberRows(reorderField, resolveKeyField(def), initialRows);
  let selected: Selection | null = null;
  const unsearchable = validateSearchFields(def);
  if (unsearchable) {
    throw new SourceError(unsearchable.code, unsearchable.params);
  }
  const searchFields = listSearchFields(def);
  const totals = listTotalFields(def).map((field) => field.key);
  let matched: Selection | null = null;
  // Count, totals, groups and the sorted page all read one pass over the rows per query.
  const matching = (query: QueryState) => {
    const fresh =
      matched !== null &&
      matched.source === rows &&
      sameFilters(matched.query, query);
    if (!fresh) {
      matched = {
        source: rows,
        query,
        rows: filterRows(def, rows, query, searchFields),
      };
    }
    return (matched as Selection).rows;
  };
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
  return withLiteralFilters(
    def,
    {
      capabilities: listGridCapabilities(def, true),
      features: ALL_FEATURES,
      fetchPage: async (query, limit) => {
        const offset = Number(query.cursor ?? 0) || 0;
        const found = select(query);
        const end = offset + limit;
        const hasNext = end < found.length;
        return {
          rows: found.slice(offset, end),
          nextCursor: hasNext ? String(end) : null,
        };
      },
      fetchCount: async (query) => ({
        count: matching(query).length,
        capped: false,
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
        }));
      },
      fetchFacets: async (query) =>
        listFacetFields(def).flatMap(({ key }) => {
          const others = query.filters.filter((filter) => filter.field !== key);
          const tallies = new Map<string, FacetTally>();
          for (const row of filterRows(
            def,
            rows,
            { ...query, filters: others },
            searchFields,
          )) {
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
          truncated: groups.length > GROUP_LIMIT,
        };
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
        const refused = validateEditBatch(def, edits, editLimit);
        if (refused) {
          throw new SourceError(refused.code, refused.params);
        }
        const byId = new Map(rows.map((row) => [readRowKey(def, row), row]));
        const transitions = listAllTransitions(def);
        const failures = edits.flatMap((edit): EditFailure[] => {
          const failure = validateCellEdit(def, editableSet, transitions, edit);
          if (failure) {
            return [failure];
          }
          const row = byId.get(edit.id);
          if (!row) {
            return [toEditFailure(edit, "unknown_row")];
          }
          const field = getField(def, edit.field) as BaseFieldDef;
          const current = row[edit.field] ?? null;
          return sameCellValue(field, current, edit.expected)
            ? []
            : [{ ...toEditFailure(edit, "conflict"), current }];
        });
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
        return { saved: true, rows: [...changed.values()] };
      },
      matchesRow: createRowMatch(def, searchFields),
    },
    options.timeZone,
  );
}

// Rows still on their way give a source whose every read waits for them, so a grid can mount before its data arrives.
function createPendingSource(
  def: BaseGridDef,
  pending: Promise<GridRow[]>,
  options: MemorySourceOptions,
): DataSource {
  const ready = pending.then((rows) => createRowsSource(def, rows, options));
  ready.catch(() => undefined);
  const now = createRowsSource(def, [], options);
  return {
    capabilities: now.capabilities,
    features: now.features,
    matchesRow: now.matchesRow,
    fetchPage: async (...args) => (await ready).fetchPage(...args),
    fetchCount: async (...args) => (await ready).fetchCount(...args),
    fetchTotals: async (...args) => (await ready).fetchTotals(...args),
    fetchFacets: async (...args) => (await ready).fetchFacets(...args),
    fetchOptions: async (...args) => (await ready).fetchOptions(...args),
    fetchGroups: async (...args) => (await ready).fetchGroups(...args),
    fetchExport: async (...args) => (await ready).fetchExport(...args),
    fetchTransitions: async (...args) =>
      (await ready).fetchTransitions(...args),
    changeLane: async (...args) => (await ready).changeLane(...args),
    reorderRow: async (...args) => (await ready).reorderRow(...args),
    saveEdits: async (...args) => (await ready).saveEdits(...args),
  };
}

export function createMemorySource(
  def: BaseGridDef,
  rows: GridRow[] | Promise<GridRow[]>,
  options: MemorySourceOptions = {},
): DataSource {
  return Array.isArray(rows)
    ? createRowsSource(def, rows, options)
    : createPendingSource(def, rows, options);
}
