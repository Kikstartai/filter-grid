import {
  getField,
  isCombineOr,
  listAllTransitions,
  SourceError,
  toGroupsResult,
  type FieldOption,
  type GridRow,
  type GroupsResult,
  type LaneCount,
  type LaneCountsInput,
  type LanePage,
  type LaneRowsInput,
  type OptionSearch,
  type PageResult,
  type QueryState,
  type RowsInput,
  type TotalResult,
} from "@kikstart/filter-grid";
import {
  buildGroupsQuery,
  buildLaneCountsQuery,
  buildLaneRowsQuery,
  buildOptionsQuery,
  buildRowQuery,
  buildRowsQuery,
  buildTotalsQuery,
  selectOptions,
  toBucketValue,
  toDatabaseProblem,
  toLaneCounts,
  toLanePages,
  toPageResult,
  toTotalResults,
  type GridPagination,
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
  sumColumn,
  type SqlQuery,
} from "./sql";
import type { SqlGridDef } from "./sql-def";
import { buildTransitionsSql } from "./sql-moves";

export type SqlExecutor = <T extends object>(
  sql: SqlQuery,
  signal?: AbortSignal,
) => Promise<T[]>;

type SummedRow = Record<string, string | number | null>;

interface GroupRow extends SummedRow {
  value: string | null;
  count: number;
}

export function toSqlDef(config: GridPagination): SqlGridDef {
  return { ...config.grid, relation: config.relation };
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

export async function sqlPaginate(
  execute: SqlExecutor,
  config: GridPagination,
  { limit, ...query }: RowsInput,
  signal?: AbortSignal,
): Promise<PageResult> {
  const def = toSqlDef(config);
  const asked = buildRowsQuery(def, query, limit);
  const rows = await runSql<GridRow>(
    execute,
    printRowsSql(def, asked, isCombineOr(query)),
    signal,
  );
  return toPageResult(def, query, asked, rows);
}

export async function sqlRow(
  execute: SqlExecutor,
  config: GridPagination,
  key: string,
  signal?: AbortSignal,
): Promise<GridRow | null> {
  const def = toSqlDef(config);
  const [row] = await runSql<GridRow>(
    execute,
    printRowSql(def, buildRowQuery(def, key)),
    signal,
  );
  return row ?? null;
}

export async function sqlCount(
  execute: SqlExecutor,
  config: GridPagination,
  query: QueryState,
  signal?: AbortSignal,
): Promise<number> {
  const [row] = await runSql<{ count: number }>(
    execute,
    buildCountSql(toSqlDef(config), query),
    signal,
  );
  return Number(row.count);
}

export async function sqlTotals(
  execute: SqlExecutor,
  config: GridPagination,
  query: QueryState,
  signal?: AbortSignal,
): Promise<TotalResult[]> {
  const def = toSqlDef(config);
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

export async function sqlGroups(
  execute: SqlExecutor,
  config: GridPagination,
  query: QueryState,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  const def = toSqlDef(config);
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

export async function sqlLaneCounts(
  execute: SqlExecutor,
  config: GridPagination,
  { lanes, ...query }: LaneCountsInput,
  signal?: AbortSignal,
): Promise<LaneCount[]> {
  const def = toSqlDef(config);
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

export async function sqlLanes(
  execute: SqlExecutor,
  config: GridPagination,
  { lanes, limit, ...query }: LaneRowsInput,
  signal?: AbortSignal,
): Promise<LanePage[]> {
  const def = toSqlDef(config);
  const paged = buildLaneRowsQuery(def, query, lanes, limit);
  const rows = await runSql<GridRow>(
    execute,
    printLaneRowsSql(def, paged),
    signal,
  );
  return toLanePages(def, query, paged, groupLaneRows(rows));
}

export async function sqlOptions(
  execute: SqlExecutor,
  config: GridPagination,
  field: string,
  search: OptionSearch,
  signal?: AbortSignal,
): Promise<FieldOption[]> {
  const def = toSqlDef(config);
  const asked = buildOptionsQuery(def, field, search);
  if (asked.fixed) {
    return selectOptions(asked, asked.fixed);
  }
  const lookups = config.lookups ?? {};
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

export async function sqlTransitions(
  execute: SqlExecutor,
  config: GridPagination,
  signal?: AbortSignal,
): Promise<[string, string][]> {
  if (config.grid.laneField === undefined) {
    throw new SourceError("unsupported", { feature: "transitions" });
  }
  if (!config.transitions) {
    return listAllTransitions(config.grid);
  }
  const rows = await runSql<{ from: string; to: string }>(
    execute,
    buildTransitionsSql(config.transitions),
    signal,
  );
  return rows.map((row) => [String(row.from), String(row.to)]);
}
