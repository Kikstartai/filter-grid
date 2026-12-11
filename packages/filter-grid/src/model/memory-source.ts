import { CSV_TYPE, encodeCsv, listExportFields } from "./csv.ts";
import type {
  GridFunctions,
  GroupsResult,
  PageResult,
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
  type FieldOption,
  type BaseGridDef,
  type GridRow,
  type GridValue,
  holdsText,
  listTotalFields,
  resolveKeyField,
} from "./grid-def.ts";
import { validateGridDef } from "./grid-def-validate.ts";
import { listOrderTerms, validateRead } from "./paging.ts";
import type { QueryState } from "./query-state.ts";
import { DEFAULT_EDIT_LIMIT } from "./edits.ts";
import { evaluateEditChecks, normalizeCellEdits } from "./edit-check.ts";
import { createFilterTest, createRowMatcher } from "./match-row.ts";
import { toGroupValue } from "./groups.ts";
import { listAllTransitions } from "./board.ts";
import { sameFilters } from "./load.ts";
import { SourceError, type Problem } from "./problems.ts";
import {
  BLANK_GROUP,
  clampPageLimit,
  compareBuckets,
  GROUP_KEEP_ORDER,
  GROUP_LIMIT,
} from "./query-object.ts";
import { normalizeLaneRequest } from "./lane-request.ts";
import {
  createOptionTest,
  normalizeOptionRequest,
  selectOptions,
  type OptionRequest,
} from "./option-search.ts";
import {
  evaluateMoveChecks,
  getRequestedRowKey,
  isMoveWriteChange,
  normalizeMoveKey,
  readMoveRowKey,
} from "./move-check.ts";
import { numberRows, type MoveWrite } from "./reorder.ts";
import { createAfterTest, orderRows } from "./sort-rows.ts";
import { decodeMemoryCursor, encodeMemoryCursor } from "./memory-cursor.ts";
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
function listRowOptions(asked: OptionRequest, rows: GridRow[]): FieldOption[] {
  const isKept = createOptionTest(asked);
  const labels = new Map<string, string>();
  for (const row of rows) {
    const value = readOptionText(row, asked.field.key);
    const label = readOptionText(row, asked.labelField);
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

function readGroupLabel(
  label: string | undefined,
  members: GridRow[],
): string | null {
  if (label === undefined) {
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

// The groups are ranked and cut first, as the database does, and only then is a value that heads no group dropped.
function listMemoryGroups(
  def: BaseGridDef,
  key: string,
  rows: GridRow[],
): GroupsResult {
  const field = getField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  const emptyIsBlank = holdsText(field);
  const sums = listTotalFields(def).map((total) => total.key);
  const grouped = new Map<string, Grouped>();
  for (const row of rows) {
    const cell = row[key] ?? null;
    const raw = emptyIsBlank && cell === "" ? null : cell;
    const bucket = raw === null ? BLANK_GROUP : String(raw);
    const group = grouped.get(bucket) ?? { raw, members: [] };
    group.members.push(row);
    grouped.set(bucket, group);
  }
  const ranked = [...grouped]
    .map(([value, { raw, members }]) => ({
      value,
      raw,
      count: members.length,
      members,
    }))
    .sort(compareBuckets(GROUP_KEEP_ORDER, field));
  return {
    groups: ranked.slice(0, GROUP_LIMIT).flatMap(({ raw, count, members }) => {
      const value = toGroupValue(field, raw);
      if (value === null) {
        return [];
      }
      return [
        {
          value,
          label: readGroupLabel(field.lookup?.labelField, members),
          count,
          sums: toSumNumbers(sumRows(sums, members)),
        },
      ];
    }),
    truncated: ranked.length > GROUP_LIMIT,
  };
}

// The rows are in the cursor's order, so the test is false and then true over them, and its first true row is found by halving.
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
  const requireReadable = (query: QueryState) => {
    const refused = validateRead(def, query);
    if (refused) {
      throw new SourceError(refused.code, refused.params);
    }
  };
  // Count, totals, groups and the ordered page all read one pass over the rows per query.
  const matching = (query: QueryState) => {
    const fresh =
      matched !== null &&
      matched.source === rows &&
      sameFilters(matched.query, query);
    if (!fresh) {
      matched = {
        source: rows,
        query,
        rows: rows.filter(createRowMatcher(def, query)),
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
        rows: orderRows(def, matching(query), listOrderTerms(def, query)),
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
  const readPage = (query: QueryState, limit: number): PageResult => {
    const size = clampPageLimit(limit);
    const found = select(query);
    const start = query.cursor
      ? findFirstAfter(
          found,
          createAfterTest(
            def,
            listOrderTerms(def, query),
            decodeMemoryCursor(def, query, query.cursor),
          ),
        )
      : 0;
    const page = found.slice(start, start + size);
    const last = page[page.length - 1];
    return {
      rows: page,
      nextCursor:
        start + size < found.length && last
          ? encodeMemoryCursor(def, query, last)
          : null,
    };
  };
  const readSummary = (
    query: QueryState,
    { includeCount, includeTotals }: SummaryIncludes,
  ): Summary => {
    const found = matching(query);
    const sums = listTotalFields(def).map((field) => field.key);
    const summed = toSumNumbers(sumRows(sums, found));
    return {
      ...(includeCount ? { count: found.length } : {}),
      ...(includeTotals
        ? {
            totals: sums.map((field) => ({
              field,
              available: true as const,
              sum: summed[field],
              rows: found.length,
            })),
          }
        : {}),
    };
  };
  const listLaneRows = (query: QueryState, lanes: string[]) => {
    const asked = normalizeLaneRequest(def, query, lanes);
    const laneQuery = {
      ...asked.query,
      filters: [asked.laneFilter],
      search: null,
    };
    requireReadable(asked.query);
    requireReadable(laneQuery);
    const inLane = createFilterTest(asked.lane, asked.laneFilter);
    const kept = rows.filter(
      (row) => createRowMatcher(def, asked.query)(row) && inLane(row),
    );
    return { asked, kept };
  };
  const getLanes: MemoryFunctions["getLanes"] = async ({
    lanes,
    limit,
    includeCounts,
    includeTransitions,
    ...query
  }) => {
    const { asked, kept } = listLaneRows(query, lanes);
    const ordered =
      limit === 0 ? [] : orderRows(def, kept, listOrderTerms(def, query));
    const size = clampPageLimit(limit);
    return {
      lanes: asked.lanes.map((lane) => {
        const inLane = ordered.filter(
          (row) => String(row[asked.lane.key] ?? "") === lane,
        );
        const page = inLane.slice(0, size);
        const last = page[page.length - 1];
        const count = kept.filter(
          (row) => String(row[asked.lane.key] ?? "") === lane,
        ).length;
        return {
          lane,
          rows: page,
          nextCursor:
            inLane.length > size && last
              ? encodeMemoryCursor(def, query, last)
              : null,
          ...(includeCounts ? { count } : {}),
        };
      }),
      ...(includeTransitions ? { transitions } : {}),
    };
  };
  return {
    getRows: async ({ limit, includeCount, includeTotals, ...query }) => {
      requireReadable(query);
      const summary = readSummary(query, { includeCount, includeTotals });
      if (query.group.length > 0) {
        return {
          ...listMemoryGroups(def, query.group[0], matching(query)),
          ...summary,
        };
      }
      const page =
        limit === 0 ? { rows: [], nextCursor: null } : readPage(query, limit);
      return { ...page, ...summary };
    },
    getLanes,
    getRow: async (key) => {
      const wanted = getRequestedRowKey(def, key);
      return wanted === null
        ? null
        : (rows.find((row) => readMoveRowKey(def, row) === wanted) ?? null);
    },
    getOptions: async (key, search) => {
      const asked = normalizeOptionRequest(def, key, search);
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
  const refused = validateRead(def, query);
  if (refused) {
    throw new SourceError(refused.code, refused.params);
  }
  const found = rows.filter(createRowMatcher(def, query));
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
