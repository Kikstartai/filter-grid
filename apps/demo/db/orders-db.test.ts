import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client, type Pool } from "pg";

import {
  BLANK_GROUP,
  defaultQuery,
  type Filter,
  type QueryState,
} from "@kikstart/filter-grid";

import { ORDERS_SERVER_DEF } from "../src/core/orders/orders-server-def";
import {
  listGridIndexes,
  listSortIndexes,
  type ServerGridDef,
} from "../src/server/grid/server-def";
import { createGridHandler } from "../src/server/grid/grid-handler";
import {
  getGridCount,
  listFacetCounts,
  listGridGroups,
  listGridPage,
  listGridTotals,
  type SqlExecutor,
} from "../src/server/grid/query-runner";
import { QueryRejected, type SqlQuery } from "../src/server/grid/sql-builder";
import { createPgExecutor } from "../src/server/grid/pg";
import { createDemoPool } from "../src/lib/pg-executor";

const OPEN: ServerGridDef = { ...ORDERS_SERVER_DEF };
const BASE = defaultQuery(ORDERS_SERVER_DEF);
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
  executor = createPgExecutor(pool, { statementTimeoutMs: 5000 });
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

function get(def: ServerGridDef, path: string): Promise<Response> {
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
    for (const index of listGridIndexes(ORDERS_SERVER_DEF)) {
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

describe("reads the demo route answers", () => {
  test(
    "three keyset pages equal one page three times the size, for every sort index",
    async () => {
      for (const index of listSortIndexes(listGridIndexes(ORDERS_SERVER_DEF))) {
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
            ORDERS_SERVER_DEF,
            execute,
            query,
            150,
          );
          const paged: string[] = [];
          let cursor: string | null = null;
          for (let page = 0; page < 3; page++) {
            const result = await listGridPage(
              ORDERS_SERVER_DEF,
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
    "an indexed filter loads in index order and the count is capped",
    async () => {
      const query: QueryState = {
        ...BASE,
        filters: [anyOf("status_code", "paid")],
      };
      const page = await listGridPage(ORDERS_SERVER_DEF, execute, query, 50);
      const stamps = page.rows.map((row) => String(row.created_at));
      expect(page.rows.every((row) => row.status_code === "paid")).toBe(true);
      expect(stamps).toEqual([...stamps].sort().reverse());
      const count = await getGridCount(
        ORDERS_SERVER_DEF,
        execute,
        query,
        false,
      );
      expect(count).toEqual({ count: 10_000, capped: true });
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
      const page = await listGridPage(ORDERS_SERVER_DEF, execute, query, 20);
      expect(page.rows.length).toBeGreaterThan(0);
      const totals = page.rows.map((row) => Number(row.total));
      expect(totals).toEqual([...totals].sort((a, b) => b - a));
    },
    SLOW,
  );

  test(
    "a filter on a field no index names, or a sort no index sorts by, is refused with the field before any SQL",
    async () => {
      calls.length = 0;
      const cases: [string, string, string][] = [
        ["?f.note.blank=", "filter_not_indexed", "note"],
        ["?f.priority.any_of=high", "filter_not_indexed", "priority"],
        ["?sort=customer_name.asc", "sort_not_indexed", "customer_name"],
        ["/count?f.note.contains=gift", "filter_not_indexed", "note"],
      ];
      for (const [path, code, field] of cases) {
        const response = await get(ORDERS_SERVER_DEF, path);
        expect([path, response.status]).toEqual([path, 400]);
        expect(await response.json()).toMatchObject({
          code,
          params: { field },
        });
      }
      expect(calls).toEqual([]);
      expect(() =>
        listGridPage(
          ORDERS_SERVER_DEF,
          execute,
          { ...BASE, filters: [anyOf("priority", "high")] },
          10,
        ),
      ).toThrow(QueryRejected);
    },
    SLOW,
  );

  test(
    "negations, the search, Match any, Exact count, facets and groups on indexed fields run",
    async () => {
      for (const path of [
        "?f.customer_name.not_contains=mok",
        "?f.total.not_between=1..2",
        "?q=smith",
        "?f.region.any_of=gauteng&f.channel.any_of=web&match=any",
        "/count?exact=1&f.status_code.any_of=failed",
        "/facets?f.status_code.any_of=failed",
        "/groups?group=status_code&f.status_code.any_of=failed",
      ]) {
        const response = await get(ORDERS_SERVER_DEF, path);
        expect([path, response.status]).toEqual([path, 200]);
      }
    },
    SLOW,
  );
});

describe("summaries run live", () => {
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
        },
        {
          field: "item_count",
          available: true,
          sum: rows[0].items,
          rows: rows[0].count,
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
