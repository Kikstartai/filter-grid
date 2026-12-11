import {
  getField,
  GROUP_LIMIT,
  holdsText,
  listTotalFields,
  SourceError,
  toGroupValue,
  type BaseGridDef,
  type GridRow,
  type GroupsResult,
  type PageResult,
  type QueryState,
  type RowsResult,
  type RowsQuery,
  type Summary,
  type SummaryIncludes,
  normalizePageLimit,
} from "@kikstart/filter-grid";
import { and, count, desc, sql, sum, type SQL } from "drizzle-orm";
import type {
  PgDatabase,
  PgQueryResultHKT,
  PgTable,
  PgView,
} from "drizzle-orm/pg-core";

import { requireColumn } from "./columns.ts";
import { buildFilters, buildSearch } from "./filters.ts";
import { buildCursor, buildSorts } from "./order.ts";
import { toPage } from "./page.ts";

// Any Drizzle Postgres database, whatever its driver and schema.
export type PgDb = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

function buildWhere(
  def: BaseGridDef,
  table: PgTable | PgView,
  query: QueryState,
): SQL | undefined {
  return and(buildFilters(def, table, query), buildSearch(def, table, query));
}

function listSums(
  def: BaseGridDef,
  table: PgTable | PgView,
): Record<string, SQL<string | null>> {
  return Object.fromEntries(
    listTotalFields(def).map((field) => [
      field.key,
      sum(requireColumn(table, field.key)),
    ]),
  );
}

// Drizzle leaves an empty nested selection out of the row, so a def with no totals reads no sums.
function readSums(sums: Record<string, string | null> | undefined) {
  return Object.fromEntries(
    Object.entries(sums ?? {}).map(([key, value]) => [key, Number(value ?? 0)]),
  );
}

async function readPage(
  db: PgDb,
  table: PgTable | PgView,
  def: BaseGridDef,
  query: QueryState,
  limit: number,
): Promise<PageResult> {
  const rows = await db
    .select()
    .from(table)
    .where(and(buildWhere(def, table, query), buildCursor(def, table, query)))
    .orderBy(...buildSorts(def, table, query))
    .limit(limit + 1);
  return toPage(def, query, rows as GridRow[], limit);
}

// A text field's empty text heads the blank group with its nulls; the groups rank largest first, ties by the bucket in the column's own order, and are cut before a value that heads no group is dropped.
async function readGroups(
  db: PgDb,
  table: PgTable | PgView,
  def: BaseGridDef,
  query: QueryState,
): Promise<GroupsResult> {
  const field = getField(def, query.group[0]);
  if (!field) {
    throw new SourceError("unknown_field", { field: query.group[0] });
  }
  const column = requireColumn(table, field.key);
  const bucket = holdsText(field) ? sql`nullif(${column}, '')` : sql`${column}`;
  const labelField = field.lookup?.labelField;
  const rows = await db
    .select({
      value: sql<string | null>`${bucket}::text`,
      label: labelField
        ? sql<
            string | null
          >`min(nullif(${requireColumn(table, labelField)}::text, '') collate "pg_c_utf8")`
        : sql<null>`null`,
      count: count(),
      sums: listSums(def, table),
    })
    .from(table)
    .where(buildWhere(def, table, query))
    .groupBy(bucket)
    .orderBy(desc(count()), sql`${bucket} asc nulls last`)
    .limit(GROUP_LIMIT + 1);
  return {
    groups: rows.slice(0, GROUP_LIMIT).flatMap((row) => {
      const value = toGroupValue(field, row.value);
      if (value === null) {
        return [];
      }
      return [
        {
          value,
          label: row.label,
          count: row.count,
          sums: readSums(row.sums),
        },
      ];
    }),
    truncated: rows.length > GROUP_LIMIT,
  };
}

async function readSummary(
  db: PgDb,
  table: PgTable | PgView,
  def: BaseGridDef,
  query: QueryState,
  { includeCount, includeTotals }: SummaryIncludes,
): Promise<Summary> {
  const sums = includeTotals ? listSums(def, table) : {};
  if (!includeCount && Object.keys(sums).length === 0) {
    return includeTotals ? { totals: [] } : {};
  }
  const [row] = await db
    .select({ count: count(), sums })
    .from(table)
    .where(buildWhere(def, table, query));
  const summed = readSums(row.sums);
  return {
    ...(includeCount ? { count: row.count } : {}),
    ...(includeTotals
      ? {
          totals: Object.entries(summed).map(([field, total]) => ({
            field,
            available: true as const,
            sum: total,
            rows: row.count,
          })),
        }
      : {}),
  };
}

async function readResult(
  db: PgDb,
  table: PgTable | PgView,
  def: BaseGridDef,
  query: QueryState,
  limit: number,
): Promise<PageResult | GroupsResult> {
  if (query.group.length > 0) {
    return readGroups(db, table, def, query);
  }
  if (limit === 0) {
    return { rows: [], nextCursor: null };
  }
  return readPage(db, table, def, query, normalizePageLimit(limit));
}

// One getRows result: the page or the group level the query asks for and, in parallel, the count and totals it includes; a database error passes through untouched.
export async function drizzlePaginate(
  db: PgDb,
  table: PgTable | PgView,
  def: BaseGridDef,
  { limit, includeCount, includeTotals, ...query }: RowsQuery,
): Promise<RowsResult> {
  const [answer, summary] = await Promise.all([
    readResult(db, table, def, query, limit),
    readSummary(db, table, def, query, { includeCount, includeTotals }),
  ]);
  return { ...answer, ...summary };
}
