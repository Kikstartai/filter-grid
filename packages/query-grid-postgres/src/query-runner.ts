import {
  getField,
  GROUP_LIMIT,
  isAllOperationsAllowed,
  toGroupValue,
  type CountResult,
  type FacetCount,
  type GridRow,
  type GroupHeader,
  type GroupsResult,
  type PageResult,
  type QueryState,
  type TotalResult,
} from "@kikstart/query-grid";

import {
  assertDeclared,
  buildCappedCountSql,
  buildExactCountSql,
  buildFacetSql,
  buildGroupSql,
  buildPageSql,
  buildTotalSql,
  listFacetKeys,
  QueryRejected,
  sumColumn,
  toPageResult,
  type SqlQuery,
} from "./sql-builder.ts";
import { resolveGridLimits, type PostgresGridDef } from "./storage.ts";

export const QUERY_CANCELED = "57014";

const WALK_PAGE_SIZE = 1000;

export type SqlExecutor = <T extends object>(
  sql: SqlQuery,
  signal?: AbortSignal,
) => Promise<T[]>;

type SummedRow = Record<string, string | number | null>;

function readSums(
  def: PostgresGridDef,
  row: SummedRow,
): Record<string, number> {
  return Object.fromEntries(
    (def.totalFields ?? []).map((field) => [
      field,
      Number(row[sumColumn(field)]),
    ]),
  );
}

export async function listGridPage(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  limit: number,
  signal?: AbortSignal,
): Promise<PageResult> {
  const rows = await execute<GridRow>(buildPageSql(def, query, limit), signal);
  return toPageResult(def, query, rows, limit);
}

export async function* walkGridPages(
  def: PostgresGridDef,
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
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): AsyncGenerator<GridRow[]> {
  const whole: QueryState = { ...query, group: [], cursor: null };
  const limit = resolveGridLimits(def).exportLimit;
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
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  exact: boolean,
  signal?: AbortSignal,
): Promise<CountResult> {
  assertDeclared(def, query);
  if (exact && !isAllOperationsAllowed(def)) {
    throw new QueryRejected("count_unindexed");
  }
  if (exact) {
    const [row] = await execute<{ count: number }>(
      buildExactCountSql(def, query),
      signal,
    );
    return { count: row.count, capped: false, source: "exact" };
  }
  const cap = resolveGridLimits(def).countCap;
  const [row] = await execute<{ count: number }>(
    buildCappedCountSql(def, query, cap),
    signal,
  );
  return {
    count: Math.min(row.count, cap),
    capped: row.count > cap,
    source: "capped",
  };
}

export async function listGridTotals(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<TotalResult[]> {
  assertDeclared(def, query);
  const totals = def.totalFields ?? [];
  if (totals.length === 0) {
    return [];
  }
  if (!isAllOperationsAllowed(def)) {
    return totals.map((field) => ({
      field,
      available: false,
      code: "totals_unindexed",
      params: {},
    }));
  }
  const [row] = await execute<SummedRow>(buildTotalSql(def, query), signal);
  const sums = readSums(def, row);
  return totals.map((field) => ({
    field,
    available: true,
    sum: sums[field],
    rows: Number(row.count),
    source: "live",
  }));
}

export async function listFacetCounts(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<FacetCount[]> {
  assertDeclared(def, query);
  if (!isAllOperationsAllowed(def)) {
    throw new QueryRejected("facets_unindexed");
  }
  const perField = await Promise.all(
    listFacetKeys(def).map(async (key) => {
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
  def: PostgresGridDef,
  row: GroupRow,
  value: string,
): GroupHeader {
  return {
    value,
    label:
      row.label === undefined || row.label === null ? null : String(row.label),
    count: Number(row.count),
    capped: false,
    sums: readSums(def, row),
  };
}

function addSums(
  def: PostgresGridDef,
  headers: GroupHeader[],
): Record<string, number> {
  return Object.fromEntries(
    (def.totalFields ?? []).map((key) => [
      key,
      headers.reduce((sum, header) => sum + (header.sums?.[key] ?? 0), 0),
    ]),
  );
}

function nestGroups(
  def: PostgresGridDef,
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
      count: 0,
      children: [],
    };
    parent.children?.push(toGroupHeader(def, row, subvalue));
    parents.set(value, parent);
  }
  return [...parents.values()]
    .map((parent) => {
      const children = parent.children ?? [];
      return {
        ...parent,
        count: children.reduce((sum, child) => sum + child.count, 0),
        sums: addSums(def, children),
      };
    })
    .sort((a, b) => b.count - a.count);
}

export async function listGridGroups(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  assertDeclared(def, query);
  const [key] = query.group;
  if (key === undefined) {
    throw new QueryRejected("invalid_value", "invalid_value", {
      field: "group",
    });
  }
  const rows = await execute<GroupRow>(buildGroupSql(def, query), signal);
  if (query.group.length > 1) {
    const nested = rows.slice(0, GROUP_LIMIT * GROUP_LIMIT);
    return {
      groups: nestGroups(def, query, nested),
      source: "live",
      truncated: rows.length > nested.length,
    };
  }
  const field = getField(def, key);
  return {
    groups: rows.slice(0, GROUP_LIMIT).flatMap((row) => {
      const value = toGroupValue(field, row.value);
      return value === null ? [] : [toGroupHeader(def, row, value)];
    }),
    source: "live",
    truncated: rows.length > GROUP_LIMIT,
  };
}
