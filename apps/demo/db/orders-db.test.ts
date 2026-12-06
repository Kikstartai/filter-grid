import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client, type Pool } from "pg";

import {
  BLANK_GROUP,
  getGroupQuery,
  createGridSource,
  defaultQuery,
  listSortableFields,
  type DataSource,
  type Filter,
  type LanePage,
  type QueryState,
} from "@kikstart/filter-grid";

import { createPostgrestSource } from "@kikstart/filter-grid-postgrest";

import {
  ORDERS_GRID_DEF,
  ORDERS_LANE_FIELD,
  ORDERS_LANES,
  ORDERS_RELATION,
} from "../src/core/orders/orders-grid-def";
import { ORDERS_SERVER_DEF } from "../src/core/orders/orders-server-def";
import { createDataApiClient } from "../src/lib/data-api";
import { signAnonymousToken } from "../src/lib/data-api-token";
import { type SqlGridDef } from "@kikstart/filter-grid-sql";
import { callGrid } from "./grid-call";
import {
  createSqlSource,
  getGridCount,
  listLaneRows,
  listFacetCounts,
  listGridGroups,
  listGridPage,
  listGridTotals,
  type SqlExecutor,
} from "@kikstart/filter-grid-sql";
import { type SqlQuery } from "@kikstart/filter-grid-sql";
import { createPgExecutor } from "../src/lib/pg";
import { createDemoPool } from "../src/lib/pg-executor";

const OPEN: SqlGridDef = { ...ORDERS_SERVER_DEF };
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
  executor = createPgExecutor(pool);
});

afterAll(async () => {
  await client.end();
  await pool.end();
});

function anyOf(field: string, ...values: string[]): Filter {
  return { field, op: "in", values };
}

async function countSql(where: string, values: unknown[] = []) {
  const { rows } = await client.query<{ count: number }>(
    `SELECT count(*)::float8 AS count FROM orders${where ? ` WHERE ${where}` : ""}`,
    values,
  );
  return rows[0].count;
}

function get(def: SqlGridDef, path: string) {
  return callGrid(def, execute, path);
}

describe("the capped count", () => {
  test("correlated filters the planner underestimates are counted exactly and capped alike through the SQL source and the Data API", async () => {
    const filters = [...ORDERS_GRID_DEF.filters, "shipped_at"];
    const apiDef = { ...ORDERS_GRID_DEF, filters };
    const sqlDef: SqlGridDef = { ...OPEN, filters };
    const query: QueryState = {
      ...BASE,
      filters: [
        anyOf(ORDERS_LANE_FIELD, "refunded"),
        { field: "shipped_at", op: "blank" },
      ],
    };
    const exact = await countSql(
      "status_code = 'refunded' AND shipped_at IS NULL",
    );
    expect(exact).toBeGreaterThan(10_000);
    const viaSql = await getGridCount(sqlDef, execute, query, false);
    const { token } = await signAnonymousToken();
    const viaApi = await createGridSource(
      apiDef,
      createPostgrestSource(apiDef, createDataApiClient(token), {
        relation: ORDERS_RELATION,
      }),
    ).fetchCount(query, false, new AbortController().signal);
    expect(viaSql).toEqual({ count: 10_000, capped: true });
    expect(viaApi).toEqual(viaSql);
  });
});

describe("the board's lane rows", () => {
  const lanes = ["completed", "shipped", "paid", "pending", "cancelled"];
  const queries: QueryState[] = [
    { ...BASE, sort: [{ field: "rank", direction: "asc" }] },
    {
      ...BASE,
      filters: [anyOf("region", "gauteng"), anyOf(ORDERS_LANE_FIELD, "paid")],
      sort: [{ field: "shipped_at", direction: "desc" }],
    },
    {
      ...BASE,
      filters: [{ field: "total", op: "gt", value: "1000" }],
      sort: [{ field: "item_count", direction: "asc" }],
    },
  ];

  test(
    "one statement and one Data API read give every lane the page its own rows query gives, with the same cursor",
    async () => {
      const fields = ORDERS_GRID_DEF.fields.map((field) =>
        field.key === "shipped_at" ? { ...field, sortable: true } : field,
      );
      const sqlDef: SqlGridDef = { ...OPEN, fields };
      const apiDef = { ...ORDERS_GRID_DEF, fields };
      const sql = createGridSource(sqlDef, createSqlSource(sqlDef, execute));
      const { token } = await signAnonymousToken();
      const api = createGridSource(
        apiDef,
        createPostgrestSource(apiDef, createDataApiClient(token), {
          relation: ORDERS_RELATION,
          lanes: ORDERS_LANES,
        }),
      );
      const signal = new AbortController().signal;
      const readLanes = (source: DataSource, query: QueryState) =>
        Promise.all([
          source.fetchLaneRows(query, lanes, 20, signal),
          Promise.all(
            lanes.map(async (lane) => ({
              lane,
              ...(await source.fetchPage(
                {
                  ...query,
                  filters: [
                    ...query.filters.filter(
                      (filter) => filter.field !== ORDERS_LANE_FIELD,
                    ),
                    anyOf(ORDERS_LANE_FIELD, lane),
                  ],
                },
                20,
                signal,
              )),
            })),
          ),
        ]);
      const ids = (pages: LanePage[]) =>
        pages.map((page) => ({
          lane: page.lane,
          ids: page.rows.map((row) => row.id),
          more: page.nextCursor !== null,
        }));
      for (const query of queries) {
        calls.length = 0;
        const [viaSql, sqlLanes] = await readLanes(sql, query);
        expect(calls).toHaveLength(1 + lanes.length);
        const [viaApi, apiLanes] = await readLanes(api, query);
        expect(viaSql).toEqual(sqlLanes);
        expect(viaApi).toEqual(apiLanes);
        expect(ids(viaApi)).toEqual(ids(viaSql));
        expect(viaSql.some((page) => page.rows.length > 0)).toBe(true);
      }
    },
    SLOW,
  );

  test("the lane rows statement reads each lane through an index and never scans the table", async () => {
    calls.length = 0;
    await listLaneRows(OPEN, execute, { ...queries[0], lanes, limit: 51 });
    const [sql] = calls;
    const { rows } = await client.query<{ "QUERY PLAN": string }>(
      `EXPLAIN ${sql.text}`,
      sql.values,
    );
    const plan = rows.map((row) => row["QUERY PLAN"]).join("\n");
    expect(plan).toContain("orders_status_code__rank");
    expect(plan.includes("Seq Scan on orders")).toBe(false);
  });
});

describe("the plain migrations", () => {
  test("a two-word search reads the customer name's trigram index and never scans the whole table, through the SQL source and the orders view", async () => {
    const counted: SqlQuery[] = [];
    for (const search of ["zanele mokoena", "zanele 1042"]) {
      calls.length = 0;
      await getGridCount(OPEN, execute, { ...BASE, search }, true);
      counted.push(calls[0]);
    }
    const viewed = {
      text: "SELECT count(*) FROM orders_grid WHERE customer_name ILIKE $1 AND (customer_name ILIKE $2 OR order_number = $3)",
      values: ["%zanele%", "%1042%", "1042"],
    };
    for (const sql of [...counted, viewed]) {
      const { rows } = await client.query<{ "QUERY PLAN": string }>(
        `EXPLAIN ${sql.text}`,
        sql.values,
      );
      const plan = rows.map((row) => row["QUERY PLAN"]).join("\n");
      expect([
        sql.text,
        plan.includes("auto_orders_customer_name_trgm"),
      ]).toEqual([sql.text, true]);
      expect([sql.text, plan.includes("Seq Scan")]).toEqual([sql.text, false]);
    }
  });

  test("a search for an order number finds that order through the SQL source and the Data API", async () => {
    const { rows } = await client.query<{ id: string; order_number: string }>(
      "SELECT id, order_number::text FROM orders ORDER BY created_at DESC LIMIT 1",
    );
    const [order] = rows;
    const query: QueryState = { ...BASE, search: order.order_number };
    const viaSql = await listGridPage(OPEN, execute, query, 50);
    expect(viaSql.rows.map((row) => row.id)).toContain(order.id);
    const { token } = await signAnonymousToken();
    const viaApi = await createGridSource(
      ORDERS_GRID_DEF,
      createPostgrestSource(ORDERS_GRID_DEF, createDataApiClient(token), {
        relation: ORDERS_RELATION,
      }),
    ).fetchPage(query, 50, new AbortController().signal);
    expect(viaApi.rows.map((row) => row.id)).toContain(order.id);
  });
});

describe("reads the demo route answers", () => {
  test(
    "three keyset pages equal one page three times the size, for every sortable field, with and without a status filter",
    async () => {
      const sortable = listSortableFields(ORDERS_GRID_DEF).map(
        (field) => field.key,
      );
      for (const [field, filters] of sortable.flatMap((key) => [
        [key, []] as const,
        [key, [anyOf("status_code", "paid")]] as const,
      ])) {
        for (const direction of ["asc", "desc"] as const) {
          const query: QueryState = {
            ...BASE,
            filters: [...filters],
            sort: [{ field, direction }],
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
    "a filter or a sort on a field no index covers runs, under the statement timeout",
    async () => {
      for (const path of [
        "?f.note.blank=",
        "?f.priority.in=high",
        "?sort=item_count.asc",
        "/count?f.note.contains=gift",
      ]) {
        expect([path, (await get(ORDERS_SERVER_DEF, path)).ok]).toEqual([
          path,
          true,
        ]);
      }
    },
    SLOW,
  );

  test(
    "negations, the search, Match any, Exact count, facets and groups run",
    async () => {
      for (const path of [
        "?f.customer_name.not_contains=mok",
        "?f.total.not_between=1..2",
        "?q=smith",
        "?f.region.in=gauteng&f.channel.in=web&match=any",
        "/count?exact=1&f.status_code.in=failed",
        "/facets?f.status_code.in=failed&facet=status_code",
        "/groups?group=status_code&f.status_code.in=failed",
      ]) {
        expect([path, (await get(ORDERS_SERVER_DEF, path)).ok]).toEqual([
          path,
          true,
        ]);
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
          "customer_name ILIKE '%zanele%' AND customer_name NOT ILIKE '%mok%'",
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
      const facets = await listFacetCounts(OPEN, execute, query, [
        "status_code",
      ]);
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
    "two group levels, the second one request per parent, equal a live GROUP BY, and a nullable field heads a blank group",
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
      const pairs: (string | number)[][] = [];
      for (const group of grouped.groups) {
        const children = await listGridGroups(OPEN, execute, {
          ...getGroupQuery(OPEN, query, [group.value]),
          group: ["channel"],
        });
        pairs.push(
          ...children.groups.map((child) => [
            group.value,
            child.value,
            child.count,
          ]),
        );
        expect(group.count).toBe(
          children.groups.reduce((sum, child) => sum + child.count, 0),
        );
      }
      expect(pairs.sort()).toEqual(
        live.rows.map((row) => [row.status, row.channel, row.count]).sort(),
      );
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

  test(
    "the Data API's groups equal the SQL source's, one level and two, the cut of a free-text field included",
    async () => {
      const { token } = await signAnonymousToken();
      const viaApi = createPostgrestSource(
        ORDERS_GRID_DEF,
        createDataApiClient(token),
        { relation: ORDERS_RELATION },
      );
      const cases: QueryState[] = [
        { ...BASE, group: ["status_code"] },
        { ...BASE, group: ["region"], filters: [anyOf("channel", "web")] },
        { ...BASE, group: ["customer_name"] },
        { ...BASE, group: ["status_code", "region"] },
        {
          ...BASE,
          group: ["assignee", "customer_name"],
          filters: [anyOf("status_code", "failed")],
        },
      ];
      for (const query of cases) {
        const [fromApi, fromSql] = await Promise.all([
          viaApi.groups?.(query, new AbortController().signal),
          listGridGroups(OPEN, execute, query),
        ]);
        expect([query.group, fromApi]).toEqual([query.group, fromSql]);
      }
    },
    SLOW,
  );
});
