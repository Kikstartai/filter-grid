import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client, type Pool } from "pg";

import {
  BLANK_GROUP,
  defaultQuery,
  listGridIndexes,
  listSortIndexes,
  type Filter,
  type QueryState,
} from "@kikstart/filter-grid";
import {
  createGridHandler,
  getGridCount,
  listFacetCounts,
  listGridGroups,
  listGridPage,
  listGridTotals,
  QueryRejected,
  type PostgresGridDef,
  type SqlExecutor,
  type SqlQuery,
} from "@kikstart/filter-grid-postgres";
import { createPgExecutor } from "@kikstart/filter-grid-postgres/pg";

import { ORDERS_GRID_DEF } from "../src/core/orders/orders-grid-def";
import { createDemoPool } from "../src/lib/pg-executor";

const OPEN: PostgresGridDef = { ...ORDERS_GRID_DEF, enforceIndexes: false };
const BASE = defaultQuery(ORDERS_GRID_DEF);
const SLOW = 60_000;

const client = new Client({
  connectionString: process.env.FILTER_GRID_DATABASE_URL,
});
let pool: Pool;
let executor: SqlExecutor;
const calls: SqlQuery[] = [];
const execute: SqlExecutor = (sql, signal) => {
  calls.push(sql);
  return executor(sql, signal);
};

beforeAll(async () => {
  await client.connect();
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  executor = createPgExecutor(pool);
});

afterAll(async () => {
  await client.end();
  await pool.end();
});

function anyOf(field: string, ...values: string[]): Filter {
  return { field, op: "any_of", values };
}

async function countSql(where: string, values: unknown[] = []) {
  const { rows } = await client.query<{ count: number }>(
    `SELECT count(*)::float8 AS count FROM orders${where ? ` WHERE ${where}` : ""}`,
    values,
  );
  return rows[0].count;
}

function get(def: PostgresGridDef, path: string): Promise<Response> {
  const handler = createGridHandler({
    def,
    execute,
    basePath: "/api/orders",
    onError: () => undefined,
  });
  return handler(new Request(`http://grid.test/api/orders${path}`));
}

describe("the plain migrations", () => {
  test("every index the def declares, the manual order's included, stands in pg_indexes", async () => {
    const { rows } = await client.query<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'orders'",
    );
    const defs = rows.map((row) => row.indexdef);
    for (const index of listGridIndexes(ORDERS_GRID_DEF)) {
      const shape =
        "text" in index
          ? `gin (${index.text} gin_trgm_ops)`
          : "array" in index
            ? `gin (${index.array})`
            : `btree (${[...index.filter, ...index.sort, "id"].join(", ")})`;
      expect([shape, defs.some((def) => def.includes(shape))]).toEqual([
        shape,
        true,
      ]);
    }
  });
});

describe("with indexes enforced (the default)", () => {
  test(
    "three keyset pages equal one page three times the size, for every sort index",
    async () => {
      for (const index of listSortIndexes(listGridIndexes(ORDERS_GRID_DEF))) {
        const sample = index.filter.length
          ? await client.query<Record<string, string>>(
              `SELECT ${index.filter.join(", ")} FROM orders WHERE ${index.filter.map((key) => `${key} IS NOT NULL`).join(" AND ")} LIMIT 1`,
            )
          : { rows: [{}] };
        for (const direction of ["asc", "desc"] as const) {
          const query: QueryState = {
            ...BASE,
            filters: Object.entries(sample.rows[0]).map(([field, value]) =>
              anyOf(field, value),
            ),
            sort: index.sort.map((field) => ({ field, direction })),
          };
          const whole = await listGridPage(
            ORDERS_GRID_DEF,
            execute,
            query,
            150,
          );
          const paged: string[] = [];
          let cursor: string | null = null;
          for (let page = 0; page < 3; page++) {
            const result = await listGridPage(
              ORDERS_GRID_DEF,
              execute,
              { ...query, cursor },
              50,
            );
            paged.push(...result.rows.map((row) => String(row.id)));
            cursor = result.nextCursor;
            if (!cursor) {
              break;
            }
          }
          expect(paged).toEqual(whole.rows.map((row) => String(row.id)));
          expect(new Set(paged).size).toBe(paged.length);
        }
      }
    },
    SLOW,
  );

  test(
    "an indexed filter loads in index order and the count is the capped count",
    async () => {
      const query: QueryState = {
        ...BASE,
        filters: [anyOf("status_code", "paid")],
      };
      const page = await listGridPage(ORDERS_GRID_DEF, execute, query, 50);
      const stamps = page.rows.map((row) => String(row.created_at));
      expect(page.rows.every((row) => row.status_code === "paid")).toBe(true);
      expect(stamps).toEqual([...stamps].sort().reverse());
      const count = await getGridCount(ORDERS_GRID_DEF, execute, query, false);
      expect(count).toEqual({ count: 10_000, capped: true, source: "capped" });
    },
    SLOW,
  );

  test(
    "a filter and a sort from different indexes run together",
    async () => {
      const query: QueryState = {
        ...BASE,
        filters: [
          anyOf("channel", "web"),
          { field: "customer_name", op: "contains", value: "mokoena" },
        ],
        sort: [{ field: "total", direction: "desc" }],
      };
      const page = await listGridPage(ORDERS_GRID_DEF, execute, query, 20);
      expect(page.rows.length).toBeGreaterThan(0);
      const totals = page.rows.map((row) => Number(row.total));
      expect(totals).toEqual([...totals].sort((a, b) => b - a));
    },
    SLOW,
  );

  test(
    "a query the indexes do not answer, and Exact count, totals, facets and groups, are refused with their codes before any SQL",
    async () => {
      calls.length = 0;
      const cases: [string, string][] = [
        ["?f.customer_name.not_contains=mok", "filter_unindexed"],
        ["?f.note.blank=", "unindexed_query"],
        ["?f.total.not_between=1..2", "filter_unindexed"],
        ["?q=smith", "search_unindexed"],
        [
          "?f.region.any_of=gauteng&f.channel.any_of=web&match=any",
          "combine_unindexed",
        ],
        ["?sort=customer_name.asc", "sort_unindexed"],
        ["/count?exact=1", "count_unindexed"],
        ["/facets", "facets_unindexed"],
        ["/groups?group=status_code", "group_unindexed"],
      ];
      for (const [path, code] of cases) {
        const response = await get(ORDERS_GRID_DEF, path);
        expect([path, response.status]).toEqual([path, 400]);
        expect(((await response.json()) as { code: string }).code).toBe(code);
      }
      const totals = await listGridTotals(ORDERS_GRID_DEF, execute, BASE);
      expect(totals.map((total) => total.available)).toEqual([false, false]);
      expect(calls).toEqual([]);
      expect(() =>
        listGridPage(
          ORDERS_GRID_DEF,
          execute,
          { ...BASE, filters: [anyOf("priority", "high")] },
          10,
        ),
      ).toThrow(QueryRejected);
    },
    SLOW,
  );
});

describe("with indexes not enforced", () => {
  test(
    "Match any, a negation and the search run live, and Exact count equals a COUNT(*)",
    async () => {
      const query: QueryState = {
        ...BASE,
        combine: "or",
        filters: [
          anyOf("channel", "phone"),
          { field: "assignee", op: "not_blank" },
        ],
      };
      const count = await getGridCount(OPEN, execute, query, true);
      expect(count.count).toBe(
        await countSql("channel = 'phone' OR assignee IS NOT NULL"),
      );
      const page = await listGridPage(OPEN, execute, query, 30);
      expect(
        page.rows.every(
          (row) => row.channel === "phone" || row.assignee !== null,
        ),
      ).toBe(true);
      const searched: QueryState = {
        ...BASE,
        search: "zanele",
        filters: [{ field: "customer_name", op: "not_contains", value: "mok" }],
        sort: [{ field: "total", direction: "asc" }],
      };
      const exact = await getGridCount(OPEN, execute, searched, true);
      expect(exact.count).toBe(
        await countSql(
          "(customer_name || ' ' || order_number::text) ILIKE '%zanele%' AND customer_name NOT ILIKE '%mok%'",
        ),
      );
    },
    SLOW,
  );

  test(
    "totals and facets equal a live SUM and GROUP BY",
    async () => {
      const query: QueryState = {
        ...BASE,
        filters: [anyOf("channel", "phone")],
      };
      const totals = await listGridTotals(OPEN, execute, query);
      const { rows } = await client.query<{
        total: number;
        items: number;
        count: number;
      }>(
        "SELECT sum(total)::float8 AS total, sum(item_count)::float8 AS items, count(*)::float8 AS count FROM orders WHERE channel = 'phone'",
      );
      expect(totals).toEqual([
        {
          field: "total",
          available: true,
          sum: rows[0].total,
          rows: rows[0].count,
          source: "live",
        },
        {
          field: "item_count",
          available: true,
          sum: rows[0].items,
          rows: rows[0].count,
          source: "live",
        },
      ]);
      const facets = await listFacetCounts(OPEN, execute, query);
      const live = await client.query<{ value: string; count: number }>(
        "SELECT status_code AS value, count(*)::float8 AS count FROM orders WHERE channel = 'phone' GROUP BY status_code",
      );
      const status = facets.filter((facet) => facet.field === "status_code");
      expect(status.map((facet) => [facet.value, facet.count]).sort()).toEqual(
        live.rows.map((row) => [row.value, row.count]).sort(),
      );
    },
    SLOW,
  );

  test(
    "two group levels equal a live GROUP BY, and a nullable field heads a blank group",
    async () => {
      const query: QueryState = {
        ...BASE,
        filters: [anyOf("region", "gauteng")],
        group: ["status_code", "channel"],
      };
      const grouped = await listGridGroups(OPEN, execute, query);
      const live = await client.query<{
        status: string;
        channel: string;
        count: number;
      }>(
        "SELECT status_code AS status, channel, count(*)::float8 AS count FROM orders WHERE region = 'gauteng' GROUP BY status_code, channel",
      );
      const pairs = grouped.groups.flatMap((group) =>
        (group.children ?? []).map((child) => [
          group.value,
          child.value,
          child.count,
        ]),
      );
      expect(pairs.sort()).toEqual(
        live.rows.map((row) => [row.status, row.channel, row.count]).sort(),
      );
      for (const group of grouped.groups) {
        expect(group.count).toBe(
          (group.children ?? []).reduce((sum, child) => sum + child.count, 0),
        );
      }
      const byAssignee = await listGridGroups(OPEN, execute, {
        ...BASE,
        filters: [anyOf("status_code", "failed")],
        group: ["assignee"],
      });
      expect(byAssignee.groups.map((group) => group.value)).toContain(
        BLANK_GROUP,
      );
    },
    SLOW,
  );
});
