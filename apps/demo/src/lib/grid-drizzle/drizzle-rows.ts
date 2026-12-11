import {
  listTotalFields,
  type BaseGridDef,
  type GridRow,
  type PageResult,
  type QueryState,
  type RowsAnswer,
  type RowsRequest,
  type Summary,
  type SummaryIncludes,
} from "@kikstart/filter-grid";
import {
  buildCursor,
  buildFilters,
  buildSearch,
  buildSorts,
  normalizePageLimit,
  toPage,
} from "@kikstart/filter-grid-drizzle/pg";
import { and, count, getTableColumns, sum } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import type { GridDb } from "@/lib/db/drizzle";
import { toDatabaseProblem } from "@/lib/grid-query";

async function readPage(
  db: GridDb,
  table: PgTable,
  def: BaseGridDef,
  query: QueryState,
  limit: number,
): Promise<PageResult> {
  const rows = await db
    .select()
    .from(table)
    .where(
      and(
        buildFilters(def, table, query),
        buildSearch(def, table, query),
        buildCursor(def, table, query),
      ),
    )
    .orderBy(...buildSorts(def, table, query))
    .limit(limit + 1);
  return toPage(def, query, rows as GridRow[], limit);
}

async function readSummary(
  db: GridDb,
  table: PgTable,
  def: BaseGridDef,
  query: QueryState,
  { includeCount, includeTotals }: SummaryIncludes,
): Promise<Summary> {
  const fields = includeTotals ? listTotalFields(def).map((f) => f.key) : [];
  if (!includeCount && fields.length === 0) {
    return includeTotals ? { totals: [] } : {};
  }
  const columns = getTableColumns(table);
  const [row] = await db
    .select({
      count: count(),
      sums: Object.fromEntries(fields.map((key) => [key, sum(columns[key])])),
    })
    .from(table)
    .where(
      and(buildFilters(def, table, query), buildSearch(def, table, query)),
    );
  return {
    ...(includeCount ? { count: row.count } : {}),
    ...(includeTotals
      ? {
          totals: fields.map((field) => ({
            field,
            available: true as const,
            sum: Number(row.sums[field] ?? 0),
            rows: row.count,
          })),
        }
      : {}),
  };
}

// A page of rows and, beside it, the count and totals the request includes, each one statement; a cancelled statement answers query_timeout.
export async function drizzleRows(
  db: GridDb,
  table: PgTable,
  def: BaseGridDef,
  { limit, includeCount, includeTotals, ...query }: RowsRequest,
): Promise<RowsAnswer> {
  try {
    const [page, summary] = await Promise.all([
      limit === 0
        ? { rows: [], nextCursor: null }
        : readPage(db, table, def, query, normalizePageLimit(limit)),
      readSummary(db, table, def, query, { includeCount, includeTotals }),
    ]);
    return { ...page, ...summary };
  } catch (error) {
    throw toDatabaseProblem((error as Error).cause ?? error, false) ?? error;
  }
}
