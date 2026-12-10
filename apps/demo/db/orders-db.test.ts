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

import {
  dataApiCount,
  dataApiGroups,
  dataApiLaneCounts,
  dataApiLanes,
  dataApiOptions,
  dataApiPaginate,
  dataApiRow,
  dataApiTotals,
} from "../src/lib/grid-postgrest";
import type { GridPagination } from "../src/lib/grid-query";

import {
  ORDERS_GRID_DEF,
  ORDERS_LANE_FIELD,
  ORDERS_LANES,
  ORDERS_RELATION,
} from "../src/core/orders/orders-grid-def";
import {
  ORDERS_SERVER_DEF,
  ORDERS_SERVER_PAGINATION,
} from "../src/core/orders/orders-server-def";
import { createDataApiClient } from "../src/lib/data-api";
import { signAnonymousToken } from "../src/lib/data-api-token";
import {
  sqlCount,
  sqlGroups,
  sqlLaneCounts,
  sqlLanes,
  sqlOptions,
  sqlPaginate,
  sqlRow,
  sqlTotals,
  type SqlExecutor,
  type SqlGridDef,
  type SqlQuery,
} from "../src/lib/grid-sql";
import { callGrid } from "./grid-call";
import { createPgExecutor } from "../src/lib/pg";
import { createDemoPool } from "../src/lib/pg-executor";

const OPEN: SqlGridDef = { ...ORDERS_SERVER_DEF };
const OPEN_PAGINATION: GridPagination = { grid: OPEN, relation: OPEN.relation };
const API_PAGINATION: GridPagination = {
  grid: ORDERS_GRID_DEF,
  relation: ORDERS_RELATION,
};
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

describe("the count", () => {
  test("correlated filters the planner underestimates are counted exactly, alike through the SQL source and the Data API", async () => {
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
    const sqlPagination = { grid: sqlDef, relation: sqlDef.relation };
    const apiPagination = { grid: apiDef, relation: ORDERS_RELATION };
    const viaSql = await sqlCount(execute, sqlPagination, query);
    const { token } = await signAnonymousToken();
    const dataApi = createDataApiClient(token);
    const viaApi = await createGridSource(apiDef, {
      rows: (request, signal) =>
        dataApiPaginate(dataApi, apiPagination, request, signal),
      row: (key, signal) => dataApiRow(dataApi, apiPagination, key, signal),
      options: (field, search, signal) =>
        dataApiOptions(dataApi, apiPagination, field, search, signal),
      count: (query, signal) =>
        dataApiCount(dataApi, apiPagination, query, signal),
      laneCounts: (request, signal) =>
        dataApiLaneCounts(dataApi, apiPagination, request, signal),
      totals: (query, signal) =>
        dataApiTotals(dataApi, apiPagination, query, signal),
      groups: (query, signal) =>
        dataApiGroups(dataApi, apiPagination, query, signal),
    }).fetchCount(query, new AbortController().signal);
    expect(viaSql).toBe(exact);
    expect(viaApi).toBe(exact);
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
      const sorts = [...ORDERS_GRID_DEF.sorts, "shipped_at"];
      const sqlDef: SqlGridDef = { ...OPEN, sorts };
      const apiDef = { ...ORDERS_GRID_DEF, sorts };
      const sqlPagination = { grid: sqlDef, relation: sqlDef.relation };
      const apiPagination = {
        grid: apiDef,
        relation: ORDERS_RELATION,
        lanes: ORDERS_LANES,
      };
      const sql = createGridSource(sqlDef, {
        rows: (request, signal) =>
          sqlPaginate(execute, sqlPagination, request, signal),
        row: (key, signal) => sqlRow(execute, sqlPagination, key, signal),
        count: (query, signal) =>
          sqlCount(execute, sqlPagination, query, signal),
        laneCounts: (request, signal) =>
          sqlLaneCounts(execute, sqlPagination, request, signal),
        laneRows: (request, signal) =>
          sqlLanes(execute, sqlPagination, request, signal),
        totals: (query, signal) =>
          sqlTotals(execute, sqlPagination, query, signal),
        options: (field, search, signal) =>
          sqlOptions(execute, sqlPagination, field, search, signal),
        groups: (query, signal) =>
          sqlGroups(execute, sqlPagination, query, signal),
      });
      const { token } = await signAnonymousToken();
      const dataApi = createDataApiClient(token);
      const api = createGridSource(apiDef, {
        rows: (request, signal) =>
          dataApiPaginate(dataApi, apiPagination, request, signal),
        row: (key, signal) => dataApiRow(dataApi, apiPagination, key, signal),
        options: (field, search, signal) =>
          dataApiOptions(dataApi, apiPagination, field, search, signal),
        count: (query, signal) =>
          dataApiCount(dataApi, apiPagination, query, signal),
        laneCounts: (request, signal) =>
          dataApiLaneCounts(dataApi, apiPagination, request, signal),
        laneRows: (request, signal) =>
          dataApiLanes(dataApi, apiPagination, request, signal),
        totals: (query, signal) =>
          dataApiTotals(dataApi, apiPagination, query, signal),
        groups: (query, signal) =>
          dataApiGroups(dataApi, apiPagination, query, signal),
      });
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
    await sqlLanes(execute, OPEN_PAGINATION, {
      ...queries[0],
      lanes,
      limit: 51,
    });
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
      await sqlCount(execute, OPEN_PAGINATION, { ...BASE, search });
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
    const viaSql = await sqlPaginate(execute, OPEN_PAGINATION, {
      ...query,
      limit: 50,
    });
    expect(viaSql.rows.map((row) => row.id)).toContain(order.id);
    const { token } = await signAnonymousToken();
    const dataApi = createDataApiClient(token);
    const viaApi = await createGridSource(ORDERS_GRID_DEF, {
      rows: (request, signal) =>
        dataApiPaginate(dataApi, API_PAGINATION, request, signal),
      row: (key, signal) => dataApiRow(dataApi, API_PAGINATION, key, signal),
      options: (field, search, signal) =>
        dataApiOptions(dataApi, API_PAGINATION, field, search, signal),
      count: (query, signal) =>
        dataApiCount(dataApi, API_PAGINATION, query, signal),
      laneCounts: (request, signal) =>
        dataApiLaneCounts(dataApi, API_PAGINATION, request, signal),
      totals: (query, signal) =>
        dataApiTotals(dataApi, API_PAGINATION, query, signal),
      groups: (query, signal) =>
        dataApiGroups(dataApi, API_PAGINATION, query, signal),
    }).fetchPage(query, 50, new AbortController().signal);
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
          const whole = await sqlPaginate(execute, ORDERS_SERVER_PAGINATION, {
            ...query,
            limit: 150,
          });
          const paged: string[] = [];
          let cursor: string | null = null;
          for (let page = 0; page < 3; page++) {
            const result = await sqlPaginate(
              execute,
              ORDERS_SERVER_PAGINATION,
              { ...query, cursor, limit: 50 },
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
    "an indexed filter loads in index order and the count is exact",
    async () => {
      const query: QueryState = {
        ...BASE,
        filters: [anyOf("status_code", "paid")],
      };
      const page = await sqlPaginate(execute, ORDERS_SERVER_PAGINATION, {
        ...query,
        limit: 50,
      });
      const stamps = page.rows.map((row) => String(row.created_at));
      expect(page.rows.every((row) => row.status_code === "paid")).toBe(true);
      expect(stamps).toEqual([...stamps].sort().reverse());
      const count = await sqlCount(execute, ORDERS_SERVER_PAGINATION, query);
      expect(count).toBe(await countSql("status_code = 'paid'"));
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
      const page = await sqlPaginate(execute, ORDERS_SERVER_PAGINATION, {
        ...query,
        limit: 20,
      });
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
    "negations, the search, Match any, the count and groups run",
    async () => {
      for (const path of [
        "?f.customer_name.not_contains=mok",
        "?f.total.not_between=1..2",
        "?q=smith",
        "?f.region.in=gauteng&f.channel.in=web&match=any",
        "/count?f.status_code.in=failed",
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
    "Match any, a negation and the search run live, and the count equals a COUNT(*)",
    async () => {
      const query: QueryState = {
        ...BASE,
        combine: "or",
        filters: [
          anyOf("channel", "phone"),
          { field: "note", op: "not_blank" },
        ],
      };
      const count = await sqlCount(execute, OPEN_PAGINATION, query);
      expect(count).toBe(
        await countSql("channel = 'phone' OR note IS NOT NULL"),
      );
      const page = await sqlPaginate(execute, OPEN_PAGINATION, {
        ...query,
        limit: 30,
      });
      expect(
        page.rows.every((row) => row.channel === "phone" || row.note !== null),
      ).toBe(true);
      const searched: QueryState = {
        ...BASE,
        search: "zanele",
        filters: [{ field: "customer_name", op: "not_contains", value: "mok" }],
        sort: [{ field: "total", direction: "asc" }],
      };
      const exact = await sqlCount(execute, OPEN_PAGINATION, searched);
      expect(exact).toBe(
        await countSql(
          "customer_name ILIKE '%zanele%' AND customer_name NOT ILIKE '%mok%'",
        ),
      );
    },
    SLOW,
  );

  test(
    "totals equal a live SUM",
    async () => {
      const query: QueryState = {
        ...BASE,
        filters: [anyOf("channel", "phone")],
      };
      const totals = await sqlTotals(execute, OPEN_PAGINATION, query);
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
      const grouped = await sqlGroups(execute, OPEN_PAGINATION, query);
      const live = await client.query<{
        status: string;
        channel: string;
        count: number;
      }>(
        "SELECT status_code AS status, channel, count(*)::float8 AS count FROM orders WHERE region = 'gauteng' GROUP BY status_code, channel",
      );
      const pairs: (string | number)[][] = [];
      for (const group of grouped.groups) {
        const children = await sqlGroups(execute, OPEN_PAGINATION, {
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
      const byAssignee = await sqlGroups(execute, OPEN_PAGINATION, {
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
    "the Data API's groups equal the SQL source's, one level and two, the cut of a many-valued lookup field included",
    async () => {
      const { token } = await signAnonymousToken();
      const dataApi = createDataApiClient(token);
      const cases: QueryState[] = [
        { ...BASE, group: ["status_code"] },
        { ...BASE, group: ["region"], filters: [anyOf("channel", "web")] },
        { ...BASE, group: ["customer_id"] },
        { ...BASE, group: ["status_code", "region"] },
        {
          ...BASE,
          group: ["assignee", "customer_id"],
          filters: [anyOf("status_code", "failed")],
        },
      ];
      for (const query of cases) {
        const [fromApi, fromSql] = await Promise.all([
          dataApiGroups(
            dataApi,
            API_PAGINATION,
            query,
            new AbortController().signal,
          ),
          sqlGroups(execute, OPEN_PAGINATION, query),
        ]);
        expect([query.group, fromApi]).toEqual([query.group, fromSql]);
      }
    },
    SLOW,
  );
});
