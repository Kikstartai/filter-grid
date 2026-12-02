import {
  getField,
  GROUP_LIMIT,
  listFacetFields,
  toGroupValue,
  type CountResult,
  type FacetCount,
  type GridRow,
  type GroupHeader,
  type GroupsResult,
  type PageResult,
  type QueryState,
  type TotalResult,
} from "@kikstart/filter-grid";

import {
  assertDeclared,
  buildCappedCountSql,
  buildExactCountSql,
  buildFacetSql,
  buildGroupSql,
  buildPageSql,
  buildTotalSql,
  QueryRejected,
  sumColumn,
  toPageResult,
  type SqlQuery,
} from "./sql-builder";
import { resolveServerLimits, type ServerGridDef } from "./server-def";

export const QUERY_CANCELED = "57014";

const WALK_PAGE_SIZE = 1000;

export type SqlExecutor = <T extends object>(
  sql: SqlQuery,
  signal?: AbortSignal,
) => Promise<T[]>;

type SummedRow = Record<string, string | number | null>;

function readSums(
  def: ServerGridDef,
  row: SummedRow,
  prefix = "",
): Record<string, number> {
  return Object.fromEntries(
    (def.totalFields ?? []).map((field) => [
      field,
      Number(row[`${prefix}${sumColumn(field)}`]),
    ]),
  );
}

function readLabel(value: string | number | null | undefined): string | null {
  return value === undefined || value === null ? null : String(value);
}

export async function listGridPage(
  def: ServerGridDef,
  execute: SqlExecutor,
  query: QueryState,
  limit: number,
  signal?: AbortSignal,
): Promise<PageResult> {
  const rows = await execute<GridRow>(buildPageSql(def, query, limit), signal);
  return toPageResult(def, query, rows, limit);
}

export async function* walkGridPages(
  def: ServerGridDef,
  execute: SqlExecutor,
  query: QueryState,
  pageSize: number = WALK_PAGE_SIZE,
  signal?: AbortSignal,
  maxRows: number = Number.POSITIVE_INFINITY,
): AsyncGenerator<GridRow[]> {
  let cursor: string | null = query.cursor;
  let sent = 0;
  do {
    signal?.throwIfAborted();
    const page = await listGridPage(
      def,
      execute,
      { ...query, cursor },
      pageSize,
      signal,
    );
    sent += page.rows.length;
    yield page.rows;
    cursor = page.nextCursor;
  } while (cursor !== null && sent < maxRows);
}

// The result is counted up to the export limit before the first page is read, so an export too large to send is refused before a byte of it is.
export async function* walkExportPages(
  def: ServerGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): AsyncGenerator<GridRow[]> {
  const whole: QueryState = { ...query, group: [], cursor: null };
  const limit = resolveServerLimits(def).exportLimit;
  const [row] = await execute<{ count: number }>(
    buildCappedCountSql(def, whole, limit),
    signal,
  );
  if (row.count > limit) {
    throw new QueryRejected("export_too_large", "export_too_large", { limit });
  }
  yield* walkGridPages(def, execute, whole, WALK_PAGE_SIZE, signal, limit);
}

export async function getGridCount(
  def: ServerGridDef,
  execute: SqlExecutor,
  query: QueryState,
  exact: boolean,
  signal?: AbortSignal,
): Promise<CountResult> {
  assertDeclared(def, query);
  if (exact) {
    const [row] = await execute<{ count: number }>(
      buildExactCountSql(def, query),
      signal,
    );
    return { count: row.count, capped: false };
  }
  const cap = resolveServerLimits(def).countCap;
  const [row] = await execute<{ count: number }>(
    buildCappedCountSql(def, query, cap),
    signal,
  );
  return {
    count: Math.min(row.count, cap),
    capped: row.count > cap,
  };
}

export async function listGridTotals(
  def: ServerGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<TotalResult[]> {
  assertDeclared(def, query);
  const totals = def.totalFields ?? [];
  if (totals.length === 0) {
    return [];
  }
  const [row] = await execute<SummedRow>(buildTotalSql(def, query), signal);
  const sums = readSums(def, row);
  return totals.map((field) => ({
    field,
    available: true,
    sum: sums[field],
    rows: Number(row.count),
  }));
}

export async function listFacetCounts(
  def: ServerGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<FacetCount[]> {
  assertDeclared(def, query);
  const perField = await Promise.all(
    listFacetFields(def).map(async ({ key }) => {
      const rows = await execute<SummedRow>(
        buildFacetSql(def, query, key),
        signal,
      );
      return rows.flatMap((row): FacetCount[] =>
        row.value === null
          ? []
          : [
              {
                field: key,
                value: String(row.value),
                count: Number(row.count),
                sums: readSums(def, row),
              },
            ],
      );
    }),
  );
  return perField.flat();
}

interface GroupRow extends SummedRow {
  value: string | null;
  count: number;
}

function toGroupHeader(
  def: ServerGridDef,
  row: GroupRow,
  value: string,
): GroupHeader {
  return {
    value,
    label: readLabel(row.label),
    count: Number(row.count),
    capped: false,
    sums: readSums(def, row),
  };
}

function nestGroups(
  def: ServerGridDef,
  query: QueryState,
  rows: GroupRow[],
): GroupHeader[] {
  const [key, subkey] = query.group;
  const field = getField(def, key);
  const subfield = getField(def, subkey);
  const parents = new Map<string, GroupHeader>();
  for (const row of rows) {
    const value = toGroupValue(field, row.value);
    const subvalue = toGroupValue(subfield, row.subvalue);
    if (value === null || subvalue === null) {
      continue;
    }
    const parent = parents.get(value) ?? {
      ...toGroupHeader(def, row, value),
      count: Number(row.parent_count),
      sums: readSums(def, row, "parent_"),
      children: [],
    };
    parent.children?.push({
      ...toGroupHeader(def, row, subvalue),
      label: readLabel(row.sublabel),
    });
    parents.set(value, parent);
  }
  return [...parents.values()];
}

export async function listGridGroups(
  def: ServerGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  const rows = await execute<GroupRow>(buildGroupSql(def, query), signal);
  if (query.group.length > 1) {
    const kept = rows.filter((row) => Number(row.parent_rank) <= GROUP_LIMIT);
    return {
      groups: nestGroups(def, query, kept),
      truncated: kept.length < rows.length,
    };
  }
  const field = getField(def, query.group[0]);
  return {
    groups: rows.slice(0, GROUP_LIMIT).flatMap((row) => {
      const value = toGroupValue(field, row.value);
      return value === null ? [] : [toGroupHeader(def, row, value)];
    }),
    truncated: rows.length > GROUP_LIMIT,
  };
}
