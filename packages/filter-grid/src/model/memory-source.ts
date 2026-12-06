import type { Condition } from "./condition.ts";
import { encodeCsv } from "./csv.ts";
import type { GridFunctions, GroupHeader } from "./data-source.ts";
import {
  addDecimal,
  toDecimal,
  toDecimalNumber,
  ZERO,
  type Decimal,
} from "./decimal.ts";
import {
  getField,
  getReorderField,
  listReadFields,
  validateSearchFields,
  type BaseFieldDef,
  type FieldOption,
  type BaseGridDef,
  type GridRow,
  type GridValue,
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
import { createConditionTest, createRowMatcher } from "./match-row.ts";
import { sortGroups, toGroupValue } from "./groups.ts";
import { listAllTransitions } from "./board.ts";
import { sameFilters } from "./load.ts";
import { SourceError, type Problem } from "./problems.ts";
import {
  buildCountQuery,
  buildExportQuery,
  buildFacetsQuery,
  buildGroupsQuery,
  buildLaneCountsQuery,
  buildLaneRowsQuery,
  buildOptionsQuery,
  buildRowsQuery,
  buildTotalsQuery,
  compareBuckets,
  listFacetQueryFields,
  selectOptions,
  toBucketValue,
  toCountResult,
  toLaneCounts,
  toLanePages,
  toPageResult,
  validateExportCount,
  type BucketKey,
  type GroupsQuery,
  type OptionsQuery,
} from "./query-object.ts";
import { numberRows, readRowRank, type MoveWrite } from "./reorder.ts";
import { isMoveWriteChange, normalizeMoveWrites } from "./row-move.ts";
import { orderRows } from "./sort-rows.ts";
import { compareText, foldCase } from "./text-order.ts";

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

// The options a source reads off its rows: each value once, from the rows whose label matches, labelled by the smallest of those labels in text order, as Postgres's min() picks.
function listRowOptions(query: OptionsQuery, rows: GridRow[]): FieldOption[] {
  const needle = query.match === null ? null : foldCase(query.match);
  const labels = new Map<string, string>();
  for (const row of rows) {
    const value = readOptionText(row, query.field);
    const label = readOptionText(row, query.label);
    if (
      value === null ||
      label === null ||
      (needle !== null && !foldCase(label).includes(needle))
    ) {
      continue;
    }
    const known = labels.get(value);
    if (known === undefined || compareText(label, known) < 0) {
      labels.set(value, label);
    }
  }
  return [...labels].map(([value, label]) => ({ value, label }));
}

type Sums = Record<string, Decimal>;

function emptySums(fields: string[]): Sums {
  return Object.fromEntries(fields.map((field) => [field, ZERO]));
}

function addToSums(sums: Sums, fields: string[], row: GridRow): void {
  for (const field of fields) {
    sums[field] = addDecimal(sums[field], toDecimal(row[field]) ?? ZERO);
  }
}

function sumRows(fields: string[], rows: GridRow[]): Sums {
  const sums = emptySums(fields);
  for (const row of rows) {
    addToSums(sums, fields, row);
  }
  return sums;
}

function toSumNumbers(sums: Sums): Record<string, number> {
  return Object.fromEntries(
    Object.entries(sums).map(([field, sum]) => [field, toDecimalNumber(sum)]),
  );
}

interface FacetTally {
  field: string;
  value: string;
  count: number;
  sums: Sums;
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

interface GroupLevel {
  groups: GroupHeader[];
  truncated: boolean;
}

// Every bucket is ranked and cut first, as the database does, and only then does a value that heads no group drop out.
function listMemoryGroups(
  def: BaseGridDef,
  query: GroupsQuery,
  rows: GridRow[],
): GroupLevel {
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
  const ranked = [...grouped]
    .map(([value, group]) => ({ value, count: group.members.length, group }))
    .sort(compareBuckets(query.order, field));
  const groups = ranked.slice(0, query.limit).flatMap(({ count, group }) => {
    const value = toGroupValue(field, group.raw);
    if (value === null) {
      return [];
    }
    return [
      {
        value,
        label: readGroupLabel(key, group.members),
        count,
        capped: false,
        sums: toSumNumbers(sumRows(query.sums, group.members)),
      },
    ];
  });
  return { groups, truncated: ranked.length > query.limit };
}

// A lane move is allowed when the transitions hold its step; staying in the lane is no step.
function validateLaneMove(
  transitions: [string, string][],
  from: GridValue,
  to: string,
): SourceError | null {
  const known = String(from ?? "");
  if (known === to || transitions.some(([a, b]) => a === known && b === to)) {
    return null;
  }
  return new SourceError("transition_refused", { to });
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

export type MemoryFunctions = {
  [K in keyof GridFunctions]-?: Settled<NonNullable<GridFunctions[K]>>;
};

function createRowsFunctions(
  def: BaseGridDef,
  initialRows: GridRow[],
  options: MemorySourceOptions,
): MemoryFunctions {
  const editableSet = new Set(listEditableFields(def, options.editable ?? []));
  const editLimit = options.editLimit ?? DEFAULT_EDIT_LIMIT;
  const transitions = options.transitions ?? listAllTransitions(def);
  const reorderField = getReorderField(def)?.key;
  const readFields = listReadFields(def);
  let rows =
    reorderField === undefined
      ? initialRows
      : numberRows(reorderField, resolveKeyField(def), initialRows);
  let selected: Selection | null = null;
  const unsearchable = validateSearchFields(def);
  if (unsearchable) {
    throw new SourceError(unsearchable.code, unsearchable.params);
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
    const writes = normalizeMoveWrites(def, given);
    const byId = new Map(rows.map((row) => [readRowKey(def, row), row]));
    const [first] = writes;
    if (!byId.has(first.id)) {
      throw new SourceError("unknown_row", { id: first.id });
    }
    const stale = writes.some((write) => {
      const row = byId.get(write.id);
      return (
        !row ||
        (reorderField !== undefined &&
          readRowRank(row, reorderField) !== write.expected)
      );
    });
    if (stale) {
      throw new SourceError("move_conflict");
    }
    const lane = def.laneField;
    for (const write of writes) {
      const refused =
        lane !== undefined && write.lane !== undefined
          ? validateLaneMove(
              transitions,
              byId.get(write.id)?.[lane] ?? null,
              write.lane,
            )
          : null;
      if (refused) {
        throw refused;
      }
    }
    const changed = writes.filter(isMoveWriteChange).map((write) => ({
      ...byId.get(write.id),
      ...(reorderField === undefined ? {} : { [reorderField]: write.rank }),
      ...(lane === undefined || write.lane === undefined
        ? {}
        : { [lane]: write.lane }),
    }));
    const updated = new Map(changed.map((row) => [readRowKey(def, row), row]));
    rows = rows.map((row) => updated.get(readRowKey(def, row)) ?? row);
    return changed;
  };
  return {
    rows: async ({ limit, ...query }) => {
      const read = buildRowsQuery(def, query, limit);
      const found = select(query, read.where, read.order);
      const after = read.after && createConditionTest(readFields, read.after);
      const start = after ? found.findIndex(after) : 0;
      const page = start < 0 ? [] : found.slice(start, start + read.limit + 1);
      return toPageResult(def, query, read, page);
    },
    count: async ({ exact, ...query }) => {
      const counted = buildCountQuery(def, query, exact);
      return toCountResult(matching(query, counted.where).length, counted.cap);
    },
    laneCounts: async ({ lanes, ...query }) => {
      const counted = buildLaneCountsQuery(def, query, lanes);
      const tally = new Map<string, number>();
      for (const row of keep(counted.where)) {
        const lane = String(row[counted.lane] ?? "");
        tally.set(lane, (tally.get(lane) ?? 0) + 1);
      }
      return toLaneCounts(counted, tally);
    },
    laneRows: async ({ lanes, limit, ...query }) => {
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
    },
    totals: async (query) => {
      const totalled = buildTotalsQuery(def, query);
      const found = matching(query, totalled.where);
      const sums = toSumNumbers(sumRows(totalled.sums, found));
      return totalled.sums.map((field) => ({
        field,
        available: true,
        sum: sums[field],
        rows: found.length,
      }));
    },
    facets: async ({ fields, ...query }) =>
      listFacetQueryFields(def, fields).flatMap((key) => {
        const faceted = buildFacetsQuery(def, query, key);
        const tallies = new Map<string, FacetTally>();
        for (const row of keep(faceted.where)) {
          const value = toBucketValue(faceted.field, row[key]);
          const tally = tallies.get(value) ?? {
            field: key,
            value,
            count: 0,
            sums: emptySums(faceted.sums),
          };
          tally.count += 1;
          addToSums(tally.sums, faceted.sums, row);
          tallies.set(value, tally);
        }
        return [...tallies.values()]
          .sort(compareBuckets(faceted.order, getField(def, key)))
          .map((tally) => ({ ...tally, sums: toSumNumbers(tally.sums) }));
      }),
    options: async (key, search) => {
      const asked = buildOptionsQuery(def, key, search);
      return selectOptions(asked, asked.fixed ?? listRowOptions(asked, rows));
    },
    groups: async (query) => {
      const grouped = buildGroupsQuery(def, query);
      const { groups, truncated } = listMemoryGroups(
        def,
        grouped,
        matching(query, grouped.where),
      );
      return {
        groups: sortGroups(def, grouped.by.field, groups),
        truncated,
      };
    },
    export: async ({ columns, ...query }) => {
      const exported = buildExportQuery(
        def,
        query,
        columns,
        options.exportCeiling,
      );
      const counted = toCountResult(
        matching(query, exported.count.where).length,
        exported.count.cap,
      );
      const refused = validateExportCount(exported, counted);
      if (refused) {
        throw refused;
      }
      const found = select(query, exported.rows.where, exported.rows.order);
      return encodeCsv(
        exported.columns.map((key) => getField(def, key) as BaseFieldDef),
        found.slice(0, exported.rows.limit),
      );
    },
    transitions: async () => transitions,
    changeLane: async (given) => applyWrites(given),
    reorderRow: async (given) => applyWrites(given),
    saveEdits: async (edits) => {
      const refused = validateEditBatch(def, edits, editLimit);
      if (refused) {
        throw new SourceError(refused.code, refused.params);
      }
      const byId = new Map(rows.map((row) => [readRowKey(def, row), row]));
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
  };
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
    rows: async (...args) => (await ready).rows(...args),
    count: async (...args) => (await ready).count(...args),
    laneCounts: async (...args) => (await ready).laneCounts(...args),
    laneRows: async (...args) => (await ready).laneRows(...args),
    totals: async (...args) => (await ready).totals(...args),
    facets: async (...args) => (await ready).facets(...args),
    options: async (...args) => (await ready).options(...args),
    groups: async (...args) => (await ready).groups(...args),
    export: async (...args) => (await ready).export(...args),
    saveEdits: async (...args) => (await ready).saveEdits(...args),
    changeLane: async (...args) => (await ready).changeLane(...args),
    reorderRow: async (...args) => (await ready).reorderRow(...args),
    transitions: async (...args) => (await ready).transitions(...args),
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
