import {
  normalizeLaneRequest,
  type BaseGridDef,
  type GridRow,
  type LanesAnswer,
  type LanesRequest,
  type QueryState,
  normalizePageLimit,
} from "@kikstart/filter-grid";
import { and, count, sql, type SQL } from "drizzle-orm";
import { getTableColumns } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import { param, requireColumn } from "./columns.ts";
import { buildFilters, buildSearch } from "./filters.ts";
import { buildSorts } from "./order.ts";
import { toPage } from "./page.ts";
import type { GridDatabase } from "./paginate.ts";

// Each lane reads its own ordered page, one row past the limit, through a lateral join, so no lane reads more than that; the row number keeps each lane's order through the join, and a name with # cannot be a field's.
async function readLaneRows(
  db: GridDatabase,
  table: PgTable,
  def: BaseGridDef,
  query: QueryState,
  where: SQL | undefined,
  lanes: string[],
  limit: number,
): Promise<Map<string, GridRow[]>> {
  const lane = requireColumn(table, def.laneField ?? "");
  const sorts = buildSorts(def, table, query);
  const page = db
    .select({
      ...getTableColumns(table),
      "lane#at":
        sql<number>`row_number() over (order by ${sql.join(sorts, sql`, `)})`.as(
          "lane#at",
        ),
    })
    .from(table)
    .where(and(where, sql`${lane} = l.lane`))
    .orderBy(...sorts)
    .limit(limit + 1)
    .as("p");
  const { "lane#at": at, ...columns } = page._.selectedFields;
  const rows = await db
    .select({ lane: sql<string>`l.lane`, row: columns })
    .from(
      sql`unnest(cast(${param(lanes)} as ${sql.raw(lane.getSQLType())}[])) with ordinality as l(lane, at)`,
    )
    .crossJoinLateral(page)
    .orderBy(sql`l.at`, at);
  const byLane = new Map<string, GridRow[]>();
  for (const { lane: name, row } of rows) {
    byLane.set(String(name), [...(byLane.get(String(name)) ?? []), row]);
  }
  return byLane;
}

async function readLaneCounts(
  db: GridDatabase,
  table: PgTable,
  def: BaseGridDef,
  where: SQL | undefined,
): Promise<Map<string, number>> {
  const lane = requireColumn(table, def.laneField ?? "");
  const rows = await db
    .select({ lane: sql<string>`${lane}::text`, count: count() })
    .from(table)
    .where(where)
    .groupBy(lane);
  return new Map(rows.map((row) => [String(row.lane), row.count]));
}

// Every lane asked for appears once, with its first page and its count when asked; the transitions are the application's to add.
export async function drizzleLanes(
  db: GridDatabase,
  table: PgTable,
  def: BaseGridDef,
  { lanes, limit, includeCounts, ...given }: LanesRequest,
): Promise<LanesAnswer> {
  const asked = normalizeLaneRequest(def, given, lanes);
  const where = and(
    buildFilters(def, table, asked.query),
    buildSearch(def, table, asked.query),
    buildFilters(def, table, {
      ...asked.query,
      filters: [asked.laneFilter],
      search: null,
    }),
  );
  const size = normalizePageLimit(limit);
  const [pages, counts] = await Promise.all([
    limit === 0
      ? new Map<string, GridRow[]>()
      : readLaneRows(db, table, def, asked.query, where, asked.lanes, size),
    includeCounts ? readLaneCounts(db, table, def, where) : null,
  ]);
  return {
    lanes: asked.lanes.map((lane) => ({
      lane,
      ...toPage(def, asked.query, pages.get(lane) ?? [], size),
      ...(counts === null ? {} : { count: counts.get(lane) ?? 0 }),
    })),
  };
}
