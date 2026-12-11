import {
  getField,
  isCombineOr,
  toGroupsResult,
  type BaseGridDef,
  type FieldOption,
  type GridRow,
  type GroupsResult,
  type LaneCount,
  type LanePage,
  type LanesAnswer,
  type LanesRequest,
  type OptionSearch,
  type PageResult,
  type QueryState,
  type RowsAnswer,
  type RowsRequest,
  type SummaryIncludes,
  type Summary,
  type TotalResult,
  buildGroupsQuery,
  buildLaneCountsQuery,
  buildLaneRowsQuery,
  buildOptionsQuery,
  buildRowQuery,
  buildRowsQuery,
  buildTotalsQuery,
  selectOptions,
  toBucketValue,
  toLaneCounts,
  toLanePages,
  toPageResult,
  toLanesAnswer,
  toTotalResults,
} from "@kikstart/filter-grid";
import {
  buildKeysetCondition,
  sumColumn,
  toDatabaseProblem,
} from "@/lib/grid-query";

import {
  buildCountSql,
  groupLaneRows,
  printGroupSql,
  printLaneCountsSql,
  printLaneRowsSql,
  printOptionsSql,
  printRowSql,
  printRowsSql,
  printTotalsSql,
  type SqlLookup,
  type SqlQuery,
} from "./sql";
import type { SqlGridDef } from "./sql-def";
import { buildTransitionsSql } from "./sql-moves";
import type { SqlTransitions } from "./sql-write";

export type SqlExecutor = <T extends object>(
  sql: SqlQuery,
  signal?: AbortSignal,
) => Promise<T[]>;

type SummedRow = Record<string, string | number | null>;

interface GroupRow extends SummedRow {
  value: string | null;
  count: number;
}

export function toSqlDef(table: string, def: BaseGridDef): SqlGridDef {
  return { ...def, table };
}

export async function runSql<T extends object>(
  execute: SqlExecutor,
  sql: SqlQuery,
  signal?: AbortSignal,
): Promise<T[]> {
  try {
    return await execute<T>(sql, signal);
  } catch (error) {
    throw toDatabaseProblem(error, signal?.aborted ?? false) ?? error;
  }
}

function readSums(sums: string[], row: SummedRow): Record<string, number> {
  return Object.fromEntries(
    sums.map((field) => [field, Number(row[sumColumn(field)])]),
  );
}

function readLabel(value: string | number | null | undefined): string | null {
  return value === undefined || value === null ? null : String(value);
}

export interface SqlLanes {
  transitions?: SqlTransitions;
}

async function readPage(
  execute: SqlExecutor,
  def: SqlGridDef,
  query: QueryState,
  limit: number,
  signal?: AbortSignal,
): Promise<PageResult> {
  if (limit === 0) {
    return { rows: [], nextCursor: null };
  }
  const asked = buildRowsQuery(def, query, limit, buildKeysetCondition);
  const rows = await runSql<GridRow>(
    execute,
    printRowsSql(def, asked, isCombineOr(query)),
    signal,
  );
  return toPageResult(def, query, asked, rows);
}

async function readCount(
  execute: SqlExecutor,
  def: SqlGridDef,
  query: QueryState,
  signal?: AbortSignal,
): Promise<number> {
  const [row] = await runSql<{ count: number }>(
    execute,
    buildCountSql(def, query),
    signal,
  );
  return Number(row.count);
}

async function readTotals(
  execute: SqlExecutor,
  def: SqlGridDef,
  query: QueryState,
  signal?: AbortSignal,
): Promise<TotalResult[]> {
  const totalled = buildTotalsQuery(def, query);
  if (totalled.sums.length === 0) {
    return [];
  }
  const [row] = await runSql<SummedRow>(
    execute,
    printTotalsSql(def, totalled),
    signal,
  );
  return toTotalResults(
    totalled,
    readSums(totalled.sums, row),
    Number(row.count),
  );
}

async function readSummary(
  execute: SqlExecutor,
  def: SqlGridDef,
  query: QueryState,
  { includeCount, includeTotals }: SummaryIncludes,
  signal?: AbortSignal,
): Promise<Summary> {
  const [count, totals] = await Promise.all([
    includeCount ? readCount(execute, def, query, signal) : undefined,
    includeTotals ? readTotals(execute, def, query, signal) : undefined,
  ]);
  return {
    ...(count === undefined ? {} : { count }),
    ...(totals === undefined ? {} : { totals }),
  };
}

async function readGroups(
  execute: SqlExecutor,
  def: SqlGridDef,
  query: QueryState,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  const grouped = buildGroupsQuery(def, query);
  const rows = await runSql<GroupRow>(
    execute,
    printGroupSql(def, grouped),
    signal,
  );
  return toGroupsResult(
    grouped,
    getField(def, grouped.by.field),
    rows.map((row) => ({
      value: toBucketValue(grouped.by, row.value),
      raw: row.value,
      label: readLabel(row.label),
      count: Number(row.count),
      sums: readSums(grouped.sums, row),
    })),
  );
}

// The rows or the group level the request asks for, and beside it, in parallel, the count and totals it wants.
export async function sqlRows(
  execute: SqlExecutor,
  table: string,
  given: BaseGridDef,
  { limit, includeCount, includeTotals, ...query }: RowsRequest,
  signal?: AbortSignal,
): Promise<RowsAnswer> {
  const def = toSqlDef(table, given);
  const [answer, summary] = await Promise.all([
    query.group.length > 0
      ? readGroups(execute, def, query, signal)
      : readPage(execute, def, query, limit, signal),
    readSummary(execute, def, query, { includeCount, includeTotals }, signal),
  ]);
  return { ...answer, ...summary };
}

export async function sqlRow(
  execute: SqlExecutor,
  table: string,
  given: BaseGridDef,
  key: string,
  signal?: AbortSignal,
): Promise<GridRow | null> {
  const def = toSqlDef(table, given);
  const [row] = await runSql<GridRow>(
    execute,
    printRowSql(def, buildRowQuery(def, key)),
    signal,
  );
  return row ?? null;
}

async function readLaneCounts(
  execute: SqlExecutor,
  def: SqlGridDef,
  query: QueryState,
  lanes: string[],
  signal?: AbortSignal,
): Promise<LaneCount[]> {
  const counted = buildLaneCountsQuery(def, query, lanes);
  const rows = await runSql<{ lane: string; count: number }>(
    execute,
    printLaneCountsSql(def, counted),
    signal,
  );
  return toLaneCounts(
    counted,
    new Map(rows.map((row) => [String(row.lane), Number(row.count)])),
  );
}

async function readLaneRows(
  execute: SqlExecutor,
  def: SqlGridDef,
  query: QueryState,
  lanes: string[],
  limit: number,
  signal?: AbortSignal,
): Promise<LanePage[]> {
  const paged = buildLaneRowsQuery(def, query, lanes, limit);
  const rows = await runSql<GridRow>(
    execute,
    printLaneRowsSql(def, paged),
    signal,
  );
  return toLanePages(def, query, paged, groupLaneRows(rows));
}

async function readTransitions(
  execute: SqlExecutor,
  transitions: SqlTransitions,
  signal?: AbortSignal,
): Promise<[string, string][]> {
  const rows = await runSql<{ from: string; to: string }>(
    execute,
    buildTransitionsSql(transitions),
    signal,
  );
  return rows.map((row) => [String(row.from), String(row.to)]);
}

export async function sqlLanes(
  execute: SqlExecutor,
  table: string,
  given: BaseGridDef,
  lanes: SqlLanes,
  {
    lanes: asked,
    limit,
    includeCounts,
    includeTransitions,
    ...query
  }: LanesRequest,
  signal?: AbortSignal,
): Promise<LanesAnswer> {
  const def = toSqlDef(table, given);
  const [pages, counts, transitions] = await Promise.all([
    limit === 0 ? [] : readLaneRows(execute, def, query, asked, limit, signal),
    includeCounts ? readLaneCounts(execute, def, query, asked, signal) : null,
    includeTransitions && lanes.transitions
      ? readTransitions(execute, lanes.transitions, signal)
      : null,
  ]);
  return toLanesAnswer(asked, pages, counts, transitions);
}

export async function sqlOptions(
  execute: SqlExecutor,
  table: string,
  given: BaseGridDef,
  lookups: Record<string, SqlLookup>,
  field: string,
  search: OptionSearch,
  signal?: AbortSignal,
): Promise<FieldOption[]> {
  const def = toSqlDef(table, given);
  const asked = buildOptionsQuery(def, field, search);
  if (asked.fixed) {
    return selectOptions(asked, asked.fixed);
  }
  const lookup = Object.hasOwn(lookups, field) ? lookups[field] : null;
  const rows = await runSql<FieldOption>(
    execute,
    printOptionsSql(def, asked, lookup),
    signal,
  );
  return rows.map((row) => ({
    value: String(row.value),
    label: String(row.label),
  }));
}
