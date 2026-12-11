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
  type QueryState,
} from "@kikstart/filter-grid";

import {
  drizzleLanes,
  drizzleOptions,
  drizzlePaginate,
  drizzleRow,
} from "@kikstart/filter-grid-drizzle/pg";
import type { BaseGridDef } from "@kikstart/filter-grid";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";

import { ORDERS_GRID_DEF } from "../src/core/orders/orders-grid-def";
import { createDemoPool } from "../src/lib/db/pool";
import { orders } from "../src/lib/db/schema";
import { callGrid } from "./grid-call";
import { toCount, toGroupLevel, toRowsPage, toTotals } from "./rows-answer";

interface SqlQuery {
  text: string;
  values: unknown[];
}

const OPEN = ORDERS_GRID_DEF;
const BASE = defaultQuery(ORDERS_GRID_DEF);
const SLOW = 60_000;

const client = new Client({
  connectionString: process.env.FILTER_GRID_DATABASE_URL,
});
let pool: Pool;
let db: NodePgDatabase;
const calls: SqlQuery[] = [];

function readRows(
  def: BaseGridDef,
  request: Parameters<typeof drizzlePaginate>[3],
) {
  return drizzlePaginate(db, orders, def, request);
}

beforeAll(async () => {
  await client.connect();
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  db = drizzle({
    client: pool,
    logger: {
      logQuery: (text, values) => calls.push({ text, values }),
    },
  });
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

function get(def: BaseGridDef, path: string) {
  return callGrid(db, orders, def, path);
}

describe("the count", () => {
  test("correlated filters the planner underestimates are counted exactly, through the Drizzle reads", async () => {
    const filters = [...ORDERS_GRID_DEF.filters, "shipped_at"];
    const sqlDef = { ...OPEN, filters };
    const query: QueryState = {
      ...BASE,
      filters: [
        anyOf("status_code", "refunded"),
        { field: "shipped_at", op: "blank" },
      ],
    };
    const exact = await countSql(
      "status_code = 'refunded' AND shipped_at IS NULL",
    );
    expect(exact).toBeGreaterThan(10_000);
    const viaSql = toCount(
      await readRows(sqlDef, {
        ...query,
        limit: 0,
        includeCount: true,
      }),
    );
    expect(viaSql).toBe(exact);
  });
});

describe("the board's lane rows", () => {
  const lanes = ["completed", "shipped", "paid", "pending", "cancelled"];
  const queries: QueryState[] = [
    { ...BASE, sort: [{ field: "rank", direction: "asc" }] },
    {
      ...BASE,
      filters: [anyOf("region", "gauteng"), anyOf("status_code", "paid")],
      sort: [{ field: "shipped_at", direction: "desc" }],
    },
    {
      ...BASE,
      filters: [{ field: "total", op: "gt", value: "1000" }],
      sort: [{ field: "item_count", direction: "asc" }],
    },
  ];

  test(
    "one statement gives every lane the page its own rows query gives, with the same cursor",
    async () => {
      const sorts = [...ORDERS_GRID_DEF.sorts, "shipped_at"];
      const sqlDef = { ...OPEN, sorts };
      const sql = createGridSource(sqlDef, {
        getRows: (request) => readRows(sqlDef, request),
        getRow: (key) => drizzleRow(db, orders, sqlDef, key),
        getLanes: (request) => drizzleLanes(db, orders, sqlDef, request),
        getOptions: (field, search) =>
          drizzleOptions(db, orders, sqlDef, field, search),
      });
      const signal = new AbortController().signal;
      const readLanes = (source: DataSource, query: QueryState) =>
        Promise.all([
          source
            .getLanes(query, lanes, 20, {}, signal)
            .then((answer) => answer.lanes),
          Promise.all(
            lanes.map(async (lane) => ({
              lane,
              ...(await source.listRows(
                {
                  ...query,
                  filters: [
                    ...query.filters.filter(
                      (filter) => filter.field !== "status_code",
                    ),
                    anyOf("status_code", lane),
                  ],
                },
                20,
                signal,
              )),
            })),
          ),
        ]);
      for (const query of queries) {
        calls.length = 0;
        const [viaSql, sqlLanes] = await readLanes(sql, query);
        expect(calls).toHaveLength(1 + lanes.length);
        expect(viaSql).toEqual(sqlLanes);
        expect(viaSql.some((page) => page.rows.length > 0)).toBe(true);
      }
    },
    SLOW,
  );

  test("the lane rows statement reads each lane through an index and never scans the table", async () => {
    calls.length = 0;
    await drizzleLanes(db, orders, OPEN, { ...queries[0], lanes, limit: 51 });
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
  test("a two-word search reads the customer name's trigram index and never scans the whole table, through the Drizzle reads and the orders view", async () => {
    const counted: SqlQuery[] = [];
    for (const search of ["zanele mokoena", "zanele 1042"]) {
      calls.length = 0;
      toCount(
        await readRows(OPEN, {
          ...BASE,
          search,
          limit: 0,
          includeCount: true,
        }),
      );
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

  test("a search for an order number finds that order through the Drizzle reads", async () => {
    const { rows } = await client.query<{ id: string; order_number: string }>(
      "SELECT id, order_number::text FROM orders ORDER BY created_at DESC LIMIT 1",
    );
    const [order] = rows;
    const query: QueryState = { ...BASE, search: order.order_number };
    const viaSql = toRowsPage(
      await readRows(OPEN, {
        ...query,
        limit: 50,
      }),
    );
    expect(viaSql.rows.map((row) => row.id)).toContain(order.id);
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
          const whole = toRowsPage(
            await readRows(ORDERS_GRID_DEF, {
              ...query,
              limit: 150,
            }),
          );
          const paged: string[] = [];
          let cursor: string | null = null;
          for (let page = 0; page < 3; page++) {
            const result = toRowsPage(
              await readRows(ORDERS_GRID_DEF, { ...query, cursor, limit: 50 }),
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
      const page = toRowsPage(
        await readRows(ORDERS_GRID_DEF, {
          ...query,
          limit: 50,
        }),
      );
      const stamps = page.rows.map((row) => String(row.created_at));
      expect(page.rows.every((row) => row.status_code === "paid")).toBe(true);
      expect(stamps).toEqual([...stamps].sort().reverse());
      const count = toCount(
        await readRows(ORDERS_GRID_DEF, {
          ...query,
          limit: 0,
          includeCount: true,
        }),
      );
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
      const page = toRowsPage(
        await readRows(ORDERS_GRID_DEF, {
          ...query,
          limit: 20,
        }),
      );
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
        expect([path, (await get(ORDERS_GRID_DEF, path)).ok]).toEqual([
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
        expect([path, (await get(ORDERS_GRID_DEF, path)).ok]).toEqual([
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
      const count = toCount(
        await readRows(OPEN, {
          ...query,
          limit: 0,
          includeCount: true,
        }),
      );
      expect(count).toBe(
        await countSql("channel = 'phone' OR note IS NOT NULL"),
      );
      const page = toRowsPage(
        await readRows(OPEN, {
          ...query,
          limit: 30,
        }),
      );
      expect(
        page.rows.every((row) => row.channel === "phone" || row.note !== null),
      ).toBe(true);
      const searched: QueryState = {
        ...BASE,
        search: "zanele",
        filters: [{ field: "customer_name", op: "not_contains", value: "mok" }],
        sort: [{ field: "total", direction: "asc" }],
      };
      const exact = toCount(
        await readRows(OPEN, {
          ...searched,
          limit: 0,
          includeCount: true,
        }),
      );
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
      const totals = toTotals(
        await readRows(OPEN, {
          ...query,
          limit: 0,
          includeTotals: true,
        }),
      );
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
      const grouped = toGroupLevel(
        await readRows(OPEN, {
          ...query,
          limit: 0,
        }),
      );
      const live = await client.query<{
        status: string;
        channel: string;
        count: number;
      }>(
        "SELECT status_code AS status, channel, count(*)::float8 AS count FROM orders WHERE region = 'gauteng' GROUP BY status_code, channel",
      );
      const pairs: (string | number)[][] = [];
      for (const group of grouped.groups) {
        const children = toGroupLevel(
          await readRows(OPEN, {
            ...getGroupQuery(OPEN, query, [group.value]),
            group: ["channel"],
            limit: 0,
          }),
        );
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
      const byAssignee = toGroupLevel(
        await readRows(OPEN, {
          ...BASE,
          filters: [anyOf("status_code", "failed")],
          group: ["assignee"],
          limit: 0,
        }),
      );
      expect(byAssignee.groups.map((group) => group.value)).toContain(
        BLANK_GROUP,
      );
    },
    SLOW,
  );
});
