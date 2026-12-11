import {
  getField,
  listTotalFields,
  PAGE_LIMIT_DEFAULT,
  PAGE_LIMIT_MAX,
  SourceError,
  toGroupsResult,
  validateRead,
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
  buildGroupsQuery,
  buildLaneCountsQuery,
  buildLaneRowsQuery,
  buildOptionsQuery,
  buildRowQuery,
  selectOptions,
  toBucketValue,
  toLaneCounts,
  toLanePages,
  toLanesAnswer,
} from "@kikstart/filter-grid";
import { sumColumn, toDatabaseProblem } from "@/lib/grid-query";

import {
  groupLaneRows,
  printGroupSql,
  printLaneCountsSql,
  printLaneRowsSql,
  printOptionsSql,
  printRowSql,
  identifier,
  type SqlLookup,
  type SqlQuery,
} from "./sql";
import { toNextCursor } from "./sql-cursor";
import type { SqlGridDef } from "./sql-def";
import { buildTransitionsSql } from "./sql-moves";
import {
  applyCursor,
  applyFilters,
  applyLimit,
  applySearch,
  applySorts,
  column,
  fenceMatchAny,
  startSelect,
  toSql,
} from "./sql-select";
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

function requireReadable(def: SqlGridDef, query: QueryState): void {
  const problem = validateRead(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
}

function clampPageLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit < 1) {
    return PAGE_LIMIT_DEFAULT;
  }
  return Math.min(Math.floor(limit), PAGE_LIMIT_MAX);
}

// One row past the page is read, so whether a next page exists is known without a count.
export function buildPageSql(
  def: SqlGridDef,
  query: QueryState,
  limit: number,
): SqlQuery {
  requireReadable(def, query);
  let select = startSelect(def);
  select = applyFilters(select, query);
  select = applySearch(select, query);
  select = fenceMatchAny(select, query);
  select = applySorts(select, query);
  select = applyCursor(select, query);
  select = applyLimit(select, clampPageLimit(limit) + 1);
  return toSql(select);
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
  const size = clampPageLimit(limit);
  const read = buildPageSql(def, query, limit);
  const rows = await runSql<GridRow>(execute, read, signal);
  const page = rows.slice(0, size);
  const last = page.at(-1);
  return {
    rows: page,
    nextCursor:
      rows.length > size && last ? toNextCursor(def, query, last) : null,
  };
}

function summaryColumns(sums: string[]): string {
  return [
    "count(*)::float8 AS count",
    ...sums.map(
      (key) =>
        `coalesce(sum(${column(key)}), 0)::float8 AS ${identifier(sumColumn(key))}`,
    ),
  ].join(", ");
}

// The count and each total field's sum in one statement over the filtered rows, the cursor and group ignored.
export function buildSummarySql(
  def: SqlGridDef,
  query: QueryState,
  sums: string[],
): SqlQuery {
  requireReadable(def, query);
  let select = startSelect(def, summaryColumns(sums));
  select = applyFilters(select, query);
  select = applySearch(select, query);
  return toSql(select);
}

async function readSummary(
  execute: SqlExecutor,
  def: SqlGridDef,
  query: QueryState,
  { includeCount, includeTotals }: SummaryIncludes,
  signal?: AbortSignal,
): Promise<Summary> {
  const sums = includeTotals
    ? listTotalFields(def).map((field) => field.key)
    : [];
  if (!includeCount && sums.length === 0) {
    return includeTotals ? { totals: [] } : {};
  }
  const [row] = await runSql<SummedRow>(
    execute,
    buildSummarySql(def, query, sums),
    signal,
  );
  const count = Number(row.count);
  return {
    ...(includeCount ? { count } : {}),
    ...(includeTotals
      ? {
          totals: sums.map((field) => ({
            field,
            available: true as const,
            sum: Number(row[sumColumn(field)]),
            rows: count,
          })),
        }
      : {}),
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
  requireReadable(def, query);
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
