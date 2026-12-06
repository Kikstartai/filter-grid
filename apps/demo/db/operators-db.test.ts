import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client, type Pool } from "pg";

import {
  CSV_BOM,
  createGridSource,
  defaultQuery,
  encodeQuery,
  type Combinator,
  type Filter,
  type GridRow,
  type QueryState,
  type ValueFilter,
  SourceError,
  toLiteralQuery,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import { ORDERS_SERVER_DEF } from "../src/core/orders/orders-server-def";
import { DEFAULT_SQL_LIMITS, type SqlGridDef } from "@kikstart/filter-grid-sql";
import { callGrid } from "./grid-call";
import {
  getGridCount,
  listFacetCounts,
  listGridGroups,
  listGridPage,
  listGridTotals,
  type SqlExecutor,
} from "@kikstart/filter-grid-sql";
import { type SqlQuery } from "@kikstart/filter-grid-sql";
import { createPgExecutor } from "../src/lib/pg";
import { createDemoPool } from "../src/lib/pg-executor";
import { offerAll } from "./offer-all";

// Each run owns its table, so two runs against the shared database never drop each other's rows; its name starts with when it was made, so a later run sweeps one a crashed run left.
const TABLE_PREFIX = "qg_operator_files_";
const TABLE = `${TABLE_PREFIX}${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
const STALE_MS = 60 * 60 * 1000;
const ROW_COUNT = 1500;
const FOLDERS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];
const WORDS = ["Invoice", "receipt", "Report", "draft", "Contract", "memo"];
const NOTES = ["paid.pdf", "50% off", "under_review", "Final", "n/a"];
const RARE_FOLDER = "44444444-4444-4444-8444-444444444444";
const TAGS = ["red", "green", "blue", "amber"];

const DEF: SqlGridDef = offerAll({
  id: "operator-files",
  relation: TABLE,
  defaultSort: [{ field: "created_at", direction: "desc" }],
  totalFields: ["size"],
  searchFields: ["name"],
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "name", label: "Name", type: "text" },
    { key: "note", label: "Note", type: "text", nullable: true },
    { key: "size", label: "Size", type: "integer" },
    { key: "rate", label: "Rate", type: "decimal", nullable: true },
    { key: "starred", label: "Starred", type: "boolean" },
    {
      key: "category",
      label: "Category",
      type: "enum",
      options: [
        { value: "doc", label: "Doc" },
        { value: "image", label: "Image" },
        { value: "sheet", label: "Sheet" },
      ],
    },
    { key: "due", label: "Due", type: "date", nullable: true },
    { key: "created_at", label: "Created", type: "datetime" },
    { key: "deleted_at", label: "Deleted", type: "datetime", nullable: true },
    { key: "folder_id", label: "Folder", type: "id", nullable: true },
    { key: "tags", label: "Tags", type: "array", nullable: true },
    { key: "labels", label: "Labels", type: "array", nullable: true },
  ],
  indexes: [
    { filter: [], sort: ["created_at"] },
    { filter: [], sort: ["size"] },
    { filter: ["starred"], sort: ["created_at"] },
    { filter: [], sort: ["starred"] },
    { filter: ["folder_id", "deleted_at"], sort: ["created_at"] },
    { filter: [], sort: ["size", "created_at"] },
    { text: "name" },
    { array: "tags" },
    { text: "note" },
    { array: "labels" },
    { filter: ["rate", "due", "category"], sort: ["created_at"] },
  ],
});

function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function pick<T>(random: () => number, items: T[]): T {
  return items[Math.floor(random() * items.length)];
}

function maybe<T>(
  random: () => number,
  odds: number,
  value: () => T,
): T | null {
  return random() < odds ? value() : null;
}

function toStamp(at: number): string {
  return new Date(at).toISOString().replace("Z", "000Z");
}

function listRows(): GridRow[] {
  const random = createRandom(20261116);
  const start = Date.UTC(2026, 0, 1);
  return Array.from({ length: ROW_COUNT }, (_, index) => {
    const created =
      start + index * 3_600_000 + Math.floor(random() * 3_000_000);
    return {
      id: `00000000-0000-7000-8000-${String(index + 1).padStart(12, "0")}`,
      name: `${pick(random, WORDS)} ${index % 97} ${pick(random, WORDS)}`,
      note: maybe(random, 0.7, () => pick(random, NOTES)),
      size: Math.floor(random() * 500),
      rate: maybe(random, 0.8, () => Math.floor(random() * 4000) / 100),
      starred: random() < 0.3,
      category: pick(random, ["doc", "image", "sheet"]),
      due: maybe(random, 0.75, () =>
        new Date(start + Math.floor(random() * 120) * 86_400_000)
          .toISOString()
          .slice(0, 10),
      ),
      created_at: toStamp(created),
      deleted_at: maybe(random, 0.2, () => toStamp(created + 86_400_000)),
      folder_id: maybe(random, 0.85, () =>
        random() < 0.02 ? RARE_FOLDER : pick(random, FOLDERS),
      ),
      tags: maybe(random, 0.8, () => TAGS.filter(() => random() < 0.35)),
      labels: maybe(random, 0.5, () => TAGS.filter(() => random() < 0.5)),
    };
  });
}

const ROWS = listRows();
const BASE = defaultQuery(DEF);
const ZONE = "UTC";
const memory = createGridSource(DEF, createMemorySource(DEF, ROWS), {
  holdsAllRows: true,
  timeZone: ZONE,
});
const signal = new AbortController().signal;

const client = new Client({
  connectionString: process.env.FILTER_GRID_DATABASE_URL,
});
let pool: Pool;
let executor: SqlExecutor;

const calls: SqlQuery[] = [];
const execute: SqlExecutor = (sql, abort) => {
  calls.push(sql);
  return executor(sql, abort);
};

async function dropStaleTables(): Promise<void> {
  const { rows } = await client.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND starts_with(tablename, $1)",
    [TABLE_PREFIX],
  );
  for (const { tablename } of rows) {
    const made = Number(tablename.slice(TABLE_PREFIX.length).split("_")[0]);
    if (Date.now() - made > STALE_MS) {
      await client.query(`DROP TABLE IF EXISTS ${tablename}`);
    }
  }
}

async function createTable(): Promise<void> {
  await dropStaleTables();
  await client.query(`CREATE TABLE ${TABLE} (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    note text,
    size bigint NOT NULL,
    rate numeric(10, 2),
    starred boolean NOT NULL,
    category text NOT NULL,
    due date,
    created_at timestamptz NOT NULL,
    deleted_at timestamptz,
    folder_id uuid,
    tags text[],
    labels text[]
  )`);
  await client.query(
    `INSERT INTO ${TABLE} SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(
      id uuid, name text, note text, size bigint, rate numeric(10, 2), starred boolean,
      category text, due date, created_at timestamptz, deleted_at timestamptz, folder_id uuid,
      tags text[], labels text[])`,
    [JSON.stringify(ROWS)],
  );
  await client.query(`ANALYZE ${TABLE}`);
}

beforeAll(async () => {
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  executor = createPgExecutor(pool);
  await client.connect();
  await createTable();
}, 120_000);

afterAll(async () => {
  await client.query(`DROP TABLE IF EXISTS ${TABLE}`);
  await client.end();
  await pool.end();
});

async function walk(
  page: (query: QueryState) => Promise<{ ids: string[]; next: string | null }>,
  query: QueryState,
): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const result = await page({ ...query, cursor });
    ids.push(...result.ids);
    cursor = result.next;
  } while (cursor !== null);
  return ids;
}

// Postgres sees what an application's source sends: a day already turned into instants in the grid's zone.
function toLiteral(query: QueryState): QueryState {
  return toLiteralQuery(DEF, query, new Date(), ZONE);
}

function listFromPostgres(query: QueryState): Promise<string[]> {
  return walk(async (paged) => {
    const page = await listGridPage(DEF, execute, toLiteral(paged), 400);
    return {
      ids: page.rows.map((row) => String(row.id)),
      next: page.nextCursor,
    };
  }, query);
}

function listFromMemory(query: QueryState): Promise<string[]> {
  return walk(async (paged) => {
    const page = await memory.fetchPage(paged, 400, signal);
    return {
      ids: page.rows.map((row) => String(row.id)),
      next: page.nextCursor,
    };
  }, query);
}

async function expectSame(
  name: string,
  filters: Partial<QueryState>,
): Promise<string[]> {
  const query = { ...BASE, ...filters };
  const [fromPostgres, fromMemory] = await Promise.all([
    listFromPostgres(query),
    listFromMemory(query),
  ]);
  expect({ name, ids: fromPostgres }).toEqual({ name, ids: fromMemory });
  const count = await getGridCount(DEF, execute, toLiteral(query), true);
  expect({ name, count: count.count }).toEqual({
    name,
    count: fromMemory.length,
  });
  return fromMemory;
}

function one(field: string, op: ValueFilter["op"], value: string): ValueFilter {
  return { field, op, value };
}

function anyOf(field: string, ...values: (string | null)[]): Filter {
  return { field, op: "in", values };
}

function stampOf(at: number): string {
  return ROWS[at].created_at as string;
}

describe("the def and the rows", () => {
  test("the def is valid", () => {});

  test("a new type comes back in the row as the memory source holds it", async () => {
    const page = await listGridPage(
      DEF,
      execute,
      { ...BASE, sort: [{ field: "created_at", direction: "asc" }] },
      50,
    );
    expect(page.rows).toEqual(
      [...ROWS]
        .sort((a, b) =>
          String(a.created_at).localeCompare(String(b.created_at)),
        )
        .slice(0, 50),
    );
  });
});

describe("every operator answers as the memory source does", () => {
  const cases: [string, Filter[], Combinator?][] = [
    [
      "an open lower bound on the sort",
      [one("created_at", "gt", stampOf(700))],
    ],
    [
      "a closed lower bound on the sort",
      [one("created_at", "gte", stampOf(700))],
    ],
    ["an open upper bound off the sort", [one("size", "lt", "250")]],
    [
      "both bounds open on a decimal",
      [one("rate", "gt", "10"), one("rate", "lt", "20.5")],
    ],
    [
      "not between, on a nullable decimal",
      [{ field: "rate", op: "not_between", min: "10", max: "20.5" }],
    ],
    ["not equal to one number", [one("size", "neq", "250")]],
    ["at most, the complement of more than", [one("size", "lte", "250")]],
    ["on one day of a date field", [one("due", "eq", "2026-02-10")]],
    [
      "not on one day of a nullable date field",
      [one("due", "neq", "2026-02-10")],
    ],
    ["after a day of a date field", [one("due", "gt", "2026-03-01")]],
    [
      "on one day of a datetime field",
      [one("created_at", "eq", stampOf(700).slice(0, 10))],
    ],
    [
      "two filters on one field",
      [
        one("size", "gte", "100"),
        { field: "size", op: "not_between", min: "200", max: "300" },
      ],
    ],
    ["contains on the indexed text field", [one("name", "contains", "voice")]],
    ["starts with, any case", [one("name", "starts_with", "REP")]],
    ["ends with, any case", [one("name", "ends_with", "MEMO")]],
    ["ends with on a field with no index", [one("note", "ends_with", ".PDF")]],
    ["a wildcard in the value is plain text", [one("note", "contains", "50%")]],
    [
      "an underscore in the value is plain text",
      [one("note", "contains", "r_r")],
    ],
    [
      "does not contain, on a nullable field",
      [one("note", "not_contains", "pdf")],
    ],
    ["is not, matching the stored case", [one("note", "neq", "Final")]],
    ["eq on a text field, the stored case", [one("note", "eq", "Final")]],
    [
      "eq on the indexed text field",
      [one("name", "eq", ROWS[3].name as string)],
    ],
    [
      "two text filters on one field",
      [
        one("name", "contains", "invoice"),
        one("name", "not_contains", "draft"),
      ],
    ],
    ["blank on a nullable text field", [{ field: "note", op: "blank" }]],
    ["not blank on a nullable number", [{ field: "rate", op: "not_blank" }]],
    ["blank on a nullable date", [{ field: "due", op: "blank" }]],
    ["an overlap on the indexed array", [anyOf("tags", "red", "amber")]],
    ["an overlap on an array with no index", [anyOf("labels", "blue")]],
    [
      "all of on the indexed array",
      [{ field: "tags", op: "all_of", values: ["red", "blue"] }],
    ],
    [
      "all of on an array with no index",
      [{ field: "labels", op: "all_of", values: ["red", "green"] }],
    ],
    [
      "none of on an array",
      [{ field: "tags", op: "none_of", values: ["red"] }],
    ],
    ["blank on an array, null or empty", [{ field: "tags", op: "blank" }]],
    ["a boolean", [anyOf("starred", "true")]],
    [
      "a boolean beside a range on the sort",
      [anyOf("starred", "false"), one("created_at", "lt", stampOf(900))],
    ],
    [
      "a filter index on the blank field: one folder or none, not deleted",
      [
        anyOf("folder_id", FOLDERS[0], null),
        { field: "deleted_at", op: "blank" },
      ],
    ],
    [
      "none of on an id with no fixed values",
      [{ field: "folder_id", op: "none_of", values: [FOLDERS[0], FOLDERS[1]] }],
    ],
    [
      "a filter index on the blank field: one folder, not deleted",
      [anyOf("folder_id", FOLDERS[1]), { field: "deleted_at", op: "blank" }],
    ],
    [
      "match any across the new filters",
      [
        one("note", "starts_with", "under"),
        anyOf("tags", "blue"),
        one("size", "lt", "10"),
      ],
      "or",
    ],
    [
      "everything at once",
      [
        anyOf("starred", "false"),
        one("rate", "lt", "5"),
        one("due", "gte", "2026-01-15"),
        one("name", "contains", "re"),
        one("note", "neq", "n/a"),
        anyOf("tags", "green", "blue"),
      ],
    ],
  ];

  for (const [name, filters, combine = "and"] of cases) {
    test(
      name,
      async () => {
        const ids = await expectSame(name, { filters, combine });
        expect({ name, some: ids.length > 0 }).toEqual({ name, some: true });
        expect({ name, all: ids.length < ROW_COUNT }).toEqual({
          name,
          all: true,
        });
      },
      60_000,
    );
  }

  test("is not compares the exact case, so another case leaves every row in", async () => {
    const ids = await expectSame("is not, another case", {
      filters: [one("note", "neq", "final")],
    });
    expect(ids).toHaveLength(ROW_COUNT);
  }, 60_000);

  test("an ascending sort on a number pages the same way", async () => {
    await expectSame("ascending size", {
      sort: [{ field: "size", direction: "asc" }],
      filters: [one("size", "gt", "100"), one("size", "lte", "400")],
    });
  }, 60_000);

  test("the total of a filtered set is the memory source's", async () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        one("name", "starts_with", "inv"),
        { field: "size", op: "not_between", min: "50", max: "60" },
      ],
    };
    const [fromPostgres, fromMemory] = await Promise.all([
      listGridTotals(DEF, execute, query),
      memory.fetchTotals(query, signal),
    ]);
    expect(fromPostgres).toMatchObject([{ field: "size", available: true }]);
    expect(fromPostgres[0]).toMatchObject({
      sum: (fromMemory[0] as { sum: number }).sum,
      rows: (fromMemory[0] as { rows: number }).rows,
    });
  });
});

describe("with indexes not enforced, the rest answers as the memory source does", () => {
  test("Match any across fields, the search and a negation together", async () => {
    await expectSame("match any with a negation", {
      filters: [
        anyOf("starred", "true"),
        one("note", "not_contains", "paid"),
        one("size", "gt", "450"),
      ],
      combine: "or",
    });
    await expectSame("the search beside a range, sorted", {
      search: "invoice",
      filters: [one("size", "lt", "300")],
      sort: [{ field: "size", direction: "asc" }],
    });
  }, 120_000);

  test("the facet counts follow the other filters, exactly", async () => {
    const query: QueryState = {
      ...BASE,
      filters: [anyOf("category", "doc"), one("size", "gt", "100")],
    };
    const [fromPostgres, fromMemory] = await Promise.all([
      listFacetCounts(DEF, execute, query),
      memory.fetchFacets(query, signal),
    ]);
    const shape = (facets: { value: string; count: number }[]) =>
      facets.map((facet) => [facet.value, facet.count]).sort();
    expect(shape(fromPostgres)).toEqual(shape(fromMemory));
  }, 60_000);

  test("one and two group levels count every row, exactly", async () => {
    const query: QueryState = {
      ...BASE,
      filters: [one("size", "gt", "50")],
      group: ["category", "starred"],
    };
    const [fromPostgres, fromMemory] = await Promise.all([
      listGridGroups(DEF, execute, query),
      memory.fetchGroups(query, signal),
    ]);
    const shape = (
      groups: { value: string; count: number; children?: unknown[] }[],
    ) =>
      groups
        .map((group) => [
          group.value,
          group.count,
          (group.children as { value: string; count: number }[] | undefined)
            ?.map((child) => [child.value, child.count])
            .sort(),
        ])
        .sort();
    expect(shape(fromPostgres.groups)).toEqual(shape(fromMemory.groups));
    const flat = await listGridGroups(DEF, execute, {
      ...query,
      group: ["category"],
    });
    expect(flat.groups.reduce((sum, group) => sum + group.count, 0)).toBe(
      (await getGridCount(DEF, execute, { ...query, group: [] }, true)).count,
    );
  }, 60_000);
});

describe("several sort columns answer as the memory source does", () => {
  const by = (field: string, direction: "asc" | "desc") => ({
    field,
    direction,
  });

  test("a composite order pages by its whole key, both ways", async () => {
    for (const direction of ["asc", "desc"] as const) {
      const ids = await expectSame(`size then created, ${direction}`, {
        sort: [by("size", direction), by("created_at", direction)],
      });
      expect(ids).toHaveLength(ROW_COUNT);
    }
  }, 60_000);

  test("further columns from other indexes run live, each its own way", async () => {
    const cases: [string, Partial<QueryState>][] = [
      [
        "created desc, size asc",
        { sort: [by("created_at", "desc"), by("size", "asc")] },
      ],
      [
        "size asc, starred desc, created asc",
        {
          sort: [
            by("size", "asc"),
            by("starred", "desc"),
            by("created_at", "asc"),
          ],
        },
      ],
      [
        "starred filter, size desc, created asc",
        {
          filters: [anyOf("starred", "true")],
          sort: [by("created_at", "asc"), by("size", "desc")],
        },
      ],
      [
        "size desc, created asc: mixed, so not the composite index",
        { sort: [by("size", "desc"), by("created_at", "asc")] },
      ],
    ];
    for (const [name, filters] of cases) {
      const ids = await expectSame(name, filters);
      expect(ids.length).toBeGreaterThan(400);
    }
  }, 120_000);
});

describe("a composite order on the orders table", () => {
  const base = defaultQuery(ORDERS_SERVER_DEF);
  const composite: QueryState = {
    ...base,
    sort: [
      { field: "item_count", direction: "desc" },
      { field: "total", direction: "desc" },
    ],
  };

  test("pages in order by keyset at any table size, with one statement a page", async () => {
    calls.length = 0;
    const first = await listGridPage(
      ORDERS_SERVER_DEF,
      execute,
      composite,
      200,
    );
    const second = await listGridPage(
      ORDERS_SERVER_DEF,
      execute,
      { ...composite, cursor: first.nextCursor },
      200,
    );
    expect(calls).toHaveLength(2);
    const rows = [...first.rows, ...second.rows];
    expect(new Set(rows.map((row) => row.id)).size).toBe(400);
    const keys = rows.map((row) => [Number(row.item_count), Number(row.total)]);
    for (let at = 1; at < keys.length; at++) {
      const [items, total] = keys[at];
      const [lastItems, lastTotal] = keys[at - 1];
      expect(
        items < lastItems || (items === lastItems && total <= lastTotal),
      ).toBe(true);
    }
  }, 60_000);

  test("a further column no index sorts by is refused before any SQL", async () => {
    calls.length = 0;
    const sort = [
      ...base.sort,
      { field: "order_number", direction: "asc" as const },
    ];
    const refusal = await listGridPage(
      ORDERS_SERVER_DEF,
      execute,
      { ...base, sort },
      50,
    ).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(SourceError);
    expect(refusal).toMatchObject({
      code: "sort_not_indexed",
      params: { field: "order_number" },
    });
    expect(calls).toHaveLength(0);
  }, 60_000);
});

describe("an export is the memory source's file", () => {
  const read = async (def: SqlGridDef, query: QueryState, path = "") =>
    callGrid(def, execute, `/export?${encodeQuery(def, query)}${path}`);

  test("the same rows, order and cells, for a filter, a text filter and several sort columns", async () => {
    const cases: Partial<QueryState>[] = [
      {},
      { filters: [anyOf("starred", "true")] },
      { filters: [one("name", "contains", "invoice")] },
      {
        sort: [
          { field: "size", direction: "desc" },
          { field: "created_at", direction: "asc" },
        ],
      },
    ];
    for (const filters of cases) {
      const query = { ...BASE, ...filters };
      const response = await read(DEF, query);
      expect(response.ok).toBe(true);
      const text = response.ok ? String(response.value) : "";
      const expected = await memory.fetchExport(query, {}, signal);
      expect(text).toBe(expected);
    }
  }, 120_000);

  test("on 620,000 orders the whole table is refused by its capped count and a small set is sent whole", async () => {
    const base = defaultQuery(ORDERS_SERVER_DEF);
    calls.length = 0;
    const refused = await read(ORDERS_SERVER_DEF, base);
    expect(refused).toMatchObject({
      ok: false,
      code: "export_too_large",
      params: { limit: DEFAULT_SQL_LIMITS.exportLimit },
    });
    expect(calls).toHaveLength(1);
    const small: QueryState = {
      ...base,
      filters: [anyOf("status_code", "failed"), anyOf("channel", "phone")],
    };
    const count = await getGridCount(
      { ...ORDERS_SERVER_DEF },
      execute,
      small,
      true,
    );
    const sent = await read(
      ORDERS_SERVER_DEF,
      small,
      "&columns=order_number,total",
    );
    const lines = (sent.ok ? String(sent.value) : "").trimEnd().split("\r\n");
    expect(lines[0]).toBe(`${CSV_BOM}"Order","Total"`);
    expect(lines).toHaveLength(count.count + 1);
    expect(new Set(lines.slice(1).map((line) => line.split(",")[0])).size).toBe(
      count.count,
    );
  }, 120_000);
});

describe("the text index on the orders table", () => {
  const base = defaultQuery(ORDERS_SERVER_DEF);

  test("a customer name contains filter is paged in order at any table size", async () => {
    const query: QueryState = {
      ...base,
      filters: [one("customer_name", "contains", "Mokoena")],
    };
    calls.length = 0;
    const first = await listGridPage(ORDERS_SERVER_DEF, execute, query, 50);
    expect(calls).toHaveLength(1);
    expect(first.rows).toHaveLength(50);
    for (const row of first.rows) {
      expect(String(row.customer_name).toLowerCase()).toContain("mokoena");
    }
    const stamps = first.rows.map((row) => String(row.created_at));
    expect(stamps).toEqual([...stamps].sort().reverse());
    const second = await listGridPage(
      ORDERS_SERVER_DEF,
      execute,
      { ...query, cursor: first.nextCursor },
      50,
    );
    expect(second.rows[0].id).not.toBe(first.rows[49].id);
    expect(String(second.rows[0].created_at) <= stamps[49]).toBe(true);
  }, 60_000);

  test("a starts-with and an ends-with read the same index", async () => {
    for (const filter of [
      one("customer_name", "starts_with", "Zan"),
      one("customer_name", "ends_with", "ena"),
    ]) {
      const query: QueryState = { ...base, filters: [filter] };
      const page = await listGridPage(ORDERS_SERVER_DEF, execute, query, 20);
      expect(page.rows.length).toBeGreaterThan(0);
      for (const row of page.rows) {
        const name = String(row.customer_name).toLowerCase();
        expect(
          filter.op === "starts_with"
            ? name.startsWith("zan")
            : name.endsWith("ena"),
        ).toBe(true);
      }
    }
  }, 60_000);

  test("an open bound on the sort leaves the bound's own row out", async () => {
    const first = await listGridPage(ORDERS_SERVER_DEF, execute, base, 3);
    const edge = String(first.rows[1].created_at);
    const open = await listGridPage(
      ORDERS_SERVER_DEF,
      execute,
      {
        ...base,
        filters: [one("created_at", "lt", edge)],
      },
      3,
    );
    const closed = await listGridPage(
      ORDERS_SERVER_DEF,
      execute,
      { ...base, filters: [one("created_at", "lte", edge)] },
      3,
    );
    expect(String(closed.rows[0].created_at)).toBe(edge);
    expect(String(open.rows[0].created_at) < edge).toBe(true);
    expect(calls.at(-1)?.text).toContain("t.created_at <= ");
    expect(calls.at(-2)?.text).toContain("t.created_at < ");
  }, 60_000);
});
