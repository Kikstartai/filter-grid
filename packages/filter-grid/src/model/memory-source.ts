import { buildCursorCondition, type Condition } from "./condition.ts";
import { buildRowQuery } from "./row-query.ts";
import { CSV_TYPE, encodeCsv, listExportFields } from "./csv.ts";
import type {
  GridFunctions,
  GroupsResult,
  Summary,
  SummaryIncludes,
} from "./data-source.ts";
import { saveTextFile } from "./download.ts";
import {
  addDecimal,
  toDecimal,
  toSumNumbers,
  ZERO,
  type DecimalSums,
} from "./decimal.ts";
import {
  getField,
  getReorderField,
  isManualOrderField,
  listReadFields,
  type FieldOption,
  type BaseGridDef,
  type GridRow,
  type GridValue,
  resolveKeyField,
} from "./grid-def.ts";
import { validateGridDef } from "./grid-def-validate.ts";
import { listOrderTerms } from "./paging.ts";
import type { QueryState } from "./query-state.ts";
import { DEFAULT_EDIT_LIMIT } from "./edits.ts";
import { evaluateEditChecks, normalizeCellEdits } from "./edit-check.ts";
import { createConditionTest, createRowMatcher } from "./match-row.ts";
import { toGroupsResult } from "./groups.ts";
import { listAllTransitions } from "./board.ts";
import { sameFilters } from "./load.ts";
import { SourceError, type Problem } from "./problems.ts";
import {
  buildCountQuery,
  buildGroupsQuery,
  buildLaneCountsQuery,
  buildLaneRowsQuery,
  buildOptionsQuery,
  buildRowsQuery,
  buildTotalsQuery,
  selectOptions,
  createOptionTest,
  toBucketValue,
  toLaneCounts,
  toLanePages,
  toLanesAnswer,
  toPageResult,
  toTotalResults,
  type BucketKey,
  type GroupsQuery,
  type OptionsQuery,
} from "./query-object.ts";
import {
  evaluateMoveChecks,
  isMoveWriteChange,
  normalizeMoveKey,
  readMoveRowKey,
} from "./move-check.ts";
import { numberRows, type MoveWrite } from "./reorder.ts";
import { orderRows } from "./sort-rows.ts";
import { compareText } from "./text-order.ts";

export function filterRows(
  def: BaseGridDef,
  rows: GridRow[],
  query: QueryState,
): GridRow[] {
  return rows.filter(createRowMatcher(def, query));
}

function readOptionText(row: GridRow, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined || value === "") {
    return null;
  }
  return String(value);
}

// The options a source reads off its rows: each value once, from the rows whose label matches, labelled by the smallest of those labels in text order, as a SQL min() picks.
function listRowOptions(query: OptionsQuery, rows: GridRow[]): FieldOption[] {
  const isKept = createOptionTest(query);
  const labels = new Map<string, string>();
  for (const row of rows) {
    const value = readOptionText(row, query.field);
    const label = readOptionText(row, query.label);
    if (value === null || label === null || !isKept({ value, label })) {
      continue;
    }
    const known = labels.get(value);
    if (known === undefined || compareText(label, known) < 0) {
      labels.set(value, label);
    }
  }
  return [...labels].map(([value, label]) => ({ value, label }));
}

function emptySums(fields: string[]): DecimalSums {
  return Object.fromEntries(fields.map((field) => [field, ZERO]));
}

function addToSums(sums: DecimalSums, fields: string[], row: GridRow): void {
  for (const field of fields) {
    sums[field] = addDecimal(sums[field], toDecimal(row[field]) ?? ZERO);
  }
}

function sumRows(fields: string[], rows: GridRow[]): DecimalSums {
  const sums = emptySums(fields);
  for (const row of rows) {
    addToSums(sums, fields, row);
  }
  return sums;
}

function readGroupCell(key: BucketKey, row: GridRow) {
  const value = row[key.field] ?? null;
  return key.emptyIsBlank && value === "" ? null : value;
}

function readGroupLabel(key: BucketKey, members: GridRow[]): string | null {
  const { label } = key;
  if (label === null) {
    return null;
  }
  return members.reduce<string | null>((least, row) => {
    const text = readOptionText(row, label);
    return text !== null && (least === null || compareText(text, least) < 0)
      ? text
      : least;
  }, null);
}

interface Grouped {
  raw: GridValue;
  members: GridRow[];
}

function listMemoryGroups(
  def: BaseGridDef,
  query: GroupsQuery,
  rows: GridRow[],
): GroupsResult {
  const key = query.by;
  const field = getField(def, key.field);
  const grouped = new Map<string, Grouped>();
  for (const row of rows) {
    const raw = readGroupCell(key, row);
    const bucket = toBucketValue(key, raw);
    const group = grouped.get(bucket) ?? { raw, members: [] };
    group.members.push(row);
    grouped.set(bucket, group);
  }
  return toGroupsResult(
    query,
    field,
    [...grouped].map(([value, { raw, members }]) => ({
      value,
      raw,
      label: readGroupLabel(key, members),
      count: members.length,
      sums: toSumNumbers(sumRows(query.sums, members)),
    })),
  );
}

// The rows are in the order the cursor was read from, so the keyset test is false and then true over them, and its first true row is found by halving.
function findFirstAfter(
  rows: GridRow[],
  after: (row: GridRow) => boolean,
): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (after(rows[middle])) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
}

interface Selection {
  source: GridRow[];
  query: QueryState;
  rows: GridRow[];
}

export interface MemorySourceOptions {
  editable?: string[];
  editLimit?: number;
  exportCeiling?: number;
  transitions?: [string, string][];
}

type Settled<F> = F extends (...args: infer A) => Promise<infer R>
  ? (...args: A) => Promise<Exclude<R, Problem>>
  : never;

type MemoryGridFunctions = {
  [K in keyof GridFunctions]-?: Settled<NonNullable<GridFunctions[K]>>;
};

export interface MemoryFunctions extends MemoryGridFunctions {
  writeRows: (rows: GridRow[]) => Promise<GridRow[]>;
  deleteRows: (keys: string[]) => Promise<void>;
}

function createRowsFunctions(
  def: BaseGridDef,
  initialRows: GridRow[],
  options: MemorySourceOptions,
): MemoryFunctions {
  const editLimit = options.editLimit ?? DEFAULT_EDIT_LIMIT;
  const transitions = options.transitions ?? listAllTransitions(def);
  const rules = { editable: options.editable ?? [], transitions };
  const reorderField = getReorderField(def)?.key;
  const readFields = listReadFields(def);
  const placeRows = (given: GridRow[]) =>
    reorderField === undefined
      ? given
      : numberRows(reorderField, resolveKeyField(def), given);
  let rows = placeRows(initialRows);
  let selected: Selection | null = null;
  const problem = validateGridDef(def);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  let matched: Selection | null = null;
  const keep = (where: Condition, from: GridRow[] = rows) =>
    from.filter(createConditionTest(readFields, where));
  // Count, totals, groups and the ordered page all read one pass over the rows per query.
  const matching = (query: QueryState, where: Condition) => {
    const fresh =
      matched !== null &&
      matched.source === rows &&
      sameFilters(matched.query, query);
    if (!fresh) {
      matched = { source: rows, query, rows: keep(where) };
    }
    return (matched as Selection).rows;
  };
  const select = (
    query: QueryState,
    where: Condition,
    order: Parameters<typeof orderRows>[2],
  ) => {
    const fresh =
      selected !== null &&
      selected.source === rows &&
      selected.query.sort === query.sort &&
      sameFilters(selected.query, query);
    if (!fresh) {
      selected = {
        source: rows,
        query,
        rows: orderRows(def, matching(query, where), order),
      };
    }
    return (selected as Selection).rows;
  };
  const applyWrites = (given: MoveWrite[]): GridRow[] => {
    const byId = new Map(rows.map((row) => [readMoveRowKey(def, row), row]));
    const writes = evaluateMoveChecks(def, given, byId, transitions);
    const lane = def.laneField;
    const replaced = new Map(
      writes.filter(isMoveWriteChange).map((write) => {
        const row = byId.get(write.id) as GridRow;
        return [
          row,
          {
            ...row,
            ...(reorderField === undefined
              ? {}
              : { [reorderField]: write.rank }),
            ...(lane === undefined || write.lane === undefined
              ? {}
              : { [lane]: write.lane }),
          },
        ];
      }),
    );
    rows = rows.map((row) => replaced.get(row) ?? row);
    return [...replaced.values()];
  };
  const readPage = (query: QueryState, limit: number) => {
    const read = buildRowsQuery(def, query, limit, buildCursorCondition);
    const found = select(query, read.where, read.order);
    const after = read.after && createConditionTest(readFields, read.after);
    const start = after ? findFirstAfter(found, after) : 0;
    const page = found.slice(start, start + read.limit + 1);
    return toPageResult(def, query, read, page);
  };
  const readSummary = (
    query: QueryState,
    { includeCount, includeTotals }: SummaryIncludes,
  ): Summary => {
    const totalled = buildTotalsQuery(def, query);
    const found = matching(query, totalled.where);
    return {
      ...(includeCount ? { count: found.length } : {}),
      ...(includeTotals
        ? {
            totals: toTotalResults(
              totalled,
              toSumNumbers(sumRows(totalled.sums, found)),
              found.length,
            ),
          }
        : {}),
    };
  };
  const readLaneCounts = (query: QueryState, lanes: string[]) => {
    const counted = buildLaneCountsQuery(def, query, lanes);
    const tally = new Map<string, number>();
    for (const row of keep(counted.where)) {
      const lane = String(row[counted.lane] ?? "");
      tally.set(lane, (tally.get(lane) ?? 0) + 1);
    }
    return toLaneCounts(counted, tally);
  };
  const readLaneRows = (query: QueryState, lanes: string[], limit: number) => {
    const read = buildLaneRowsQuery(def, query, lanes, limit);
    const byLane = new Map<string, GridRow[]>();
    for (const row of orderRows(def, keep(read.where), read.order)) {
      const lane = String(row[read.lane] ?? "");
      const held = byLane.get(lane) ?? [];
      if (held.length <= read.limit) {
        held.push(row);
        byLane.set(lane, held);
      }
    }
    return toLanePages(def, query, read, byLane);
  };
  return {
    getRows: async ({ limit, includeCount, includeTotals, ...query }) => {
      const summary = readSummary(query, { includeCount, includeTotals });
      if (query.group.length > 0) {
        const grouped = buildGroupsQuery(def, query);
        return {
          ...listMemoryGroups(def, grouped, matching(query, grouped.where)),
          ...summary,
        };
      }
      const page =
        limit === 0 ? { rows: [], nextCursor: null } : readPage(query, limit);
      return { ...page, ...summary };
    },
    getLanes: async ({
      lanes,
      limit,
      includeCounts,
      includeTransitions,
      ...query
    }) =>
      toLanesAnswer(
        lanes,
        limit === 0 ? [] : readLaneRows(query, lanes, limit),
        includeCounts ? readLaneCounts(query, lanes) : null,
        includeTransitions ? transitions : null,
      ),
    getRow: async (key) => keep(buildRowQuery(def, key).where)[0] ?? null,
    getOptions: async (key, search) => {
      const asked = buildOptionsQuery(def, key, search);
      return selectOptions(asked, asked.fixed ?? listRowOptions(asked, rows));
    },
    export: async ({ columns, fileName, ...query }) => {
      const text = encodeMemoryExport(
        def,
        rows,
        query,
        columns,
        options.exportCeiling,
      );
      saveTextFile(fileName, CSV_TYPE, text);
    },
    moveRow: async (intent) => applyWrites(intent.writes),
    saveEdits: async (given) => {
      const edits = normalizeCellEdits(def, given, { editLimit });
      const byId = new Map(rows.map((row) => [readMoveRowKey(def, row), row]));
      const failures = evaluateEditChecks(def, edits, rules, byId);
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
      rows = rows.map((row) => changed.get(readMoveRowKey(def, row)) ?? row);
      return { saved: true, rows: [...changed.values()] };
    },
    writeRows: async (given) => {
      const written = new Map(
        given.map((row) => [readMoveRowKey(def, row), row]),
      );
      const held = new Set(rows.map((row) => readMoveRowKey(def, row)));
      rows = placeRows([
        ...rows.map((row) => {
          const next = written.get(readMoveRowKey(def, row));
          return next ? { ...row, ...next } : row;
        }),
        ...[...written].flatMap(([key, row]) => (held.has(key) ? [] : [row])),
      ]);
      const placed = new Map(
        rows.map((row) => [readMoveRowKey(def, row), row]),
      );
      return [...written.keys()].map((key) => placed.get(key) as GridRow);
    },
    deleteRows: async (keys) => {
      const dropped = new Set(keys.map((key) => normalizeMoveKey(def, key)));
      rows = rows.filter((row) => !dropped.has(readMoveRowKey(def, row)));
    },
  };
}

export const EXPORT_CEILING = 10_000;

export function encodeMemoryExport(
  def: BaseGridDef,
  rows: GridRow[],
  query: QueryState,
  columns: string[],
  ceiling: number = EXPORT_CEILING,
): string {
  const stray = columns.find(
    (key) => !getField(def, key) && !isManualOrderField(def, key),
  );
  if (stray !== undefined || columns.length === 0) {
    throw new SourceError("unknown_field", { field: stray ?? "columns" });
  }
  const given = Number.isNaN(ceiling) ? EXPORT_CEILING : Math.trunc(ceiling);
  const limit = Math.max(0, Math.min(given, EXPORT_CEILING));
  const { where } = buildCountQuery(def, query);
  const found = rows.filter(createConditionTest(listReadFields(def), where));
  if (found.length > limit) {
    throw new SourceError("export_too_large", { limit });
  }
  return encodeCsv(
    listExportFields(def, columns),
    orderRows(def, found, listOrderTerms(def, query)),
  );
}

// Rows still on their way give functions that each wait for them, so a grid can mount before its data arrives.
function createPendingFunctions(
  def: BaseGridDef,
  pending: Promise<GridRow[]>,
  options: MemorySourceOptions,
): MemoryFunctions {
  const ready = pending.then((rows) => createRowsFunctions(def, rows, options));
  ready.catch(() => undefined);
  return {
    getRows: async (...args) => (await ready).getRows(...args),
    getLanes: async (...args) => (await ready).getLanes(...args),
    getRow: async (...args) => (await ready).getRow(...args),
    getOptions: async (...args) => (await ready).getOptions(...args),
    export: async (...args) => (await ready).export(...args),
    saveEdits: async (...args) => (await ready).saveEdits(...args),
    moveRow: async (...args) => (await ready).moveRow(...args),
    writeRows: async (...args) => (await ready).writeRows(...args),
    deleteRows: async (...args) => (await ready).deleteRows(...args),
  };
}

export function createMemorySource(
  def: BaseGridDef,
  rows: GridRow[] | Promise<GridRow[]>,
  options: MemorySourceOptions = {},
): MemoryFunctions {
  return Array.isArray(rows)
    ? createRowsFunctions(def, rows, options)
    : createPendingFunctions(def, rows, options);
}
