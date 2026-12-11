import { describe, expect, test } from "bun:test";
import { Client } from "pg";

import {
  defaultQuery,
  writeRowsRequestToUrl,
  type PageResult,
  type Problem,
  type RowsRequest,
} from "@kikstart/filter-grid";

import { GET as getRow } from "../src/app/api/storefront/row/route";
import { GET as getRows } from "../src/app/api/storefront/rows/route";
import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "../src/core/storefront/storefront-grid-def";

const ROUTES = { rows: getRows, row: getRow };

async function getStorefront(
  read: keyof typeof ROUTES,
  search: string,
): Promise<{ status: number; body: unknown }> {
  const response = await ROUTES[read](
    new Request(`http://demo.test/api/storefront/${read}?${search}`),
  );
  return { status: response.status, body: await response.json() };
}

function rowsRequest(patch: Partial<RowsRequest> = {}): string {
  return writeRowsRequestToUrl({
    ...defaultQuery(STOREFRONT_GRID_DEF),
    limit: STOREFRONT_PAGE_SIZE,
    ...patch,
  }).toString();
}

describe("GET /api/storefront", () => {
  test("rows answers the first page and a cursor that continues it", async () => {
    const first = await getStorefront("rows", rowsRequest());
    expect(first.status).toBe(200);
    const page = first.body as PageResult;
    expect(page.rows).toHaveLength(STOREFRONT_PAGE_SIZE);
    expect(page.nextCursor).not.toBeNull();
    const next = await getStorefront(
      "rows",
      rowsRequest({ cursor: page.nextCursor }),
    );
    expect(next.status).toBe(200);
    const ids = new Set(page.rows.map((row) => row.id));
    for (const row of (next.body as PageResult).rows) {
      expect(ids.has(row.id)).toBe(false);
    }
  });

  test("rows keeps a category filter", async () => {
    const { status, body } = await getStorefront(
      "rows",
      rowsRequest({
        filters: [{ field: "category", op: "in", values: ["lighting"] }],
      }),
    );
    expect(status).toBe(200);
    const categories = new Set(
      (body as PageResult).rows.map((row) => row.category),
    );
    expect(categories).toEqual(new Set(["lighting"]));
  });

  test("a query the storefront cannot run answers 400 with a problem", async () => {
    for (const search of [
      rowsRequest({ filters: [{ field: "stock", op: "gt", value: "1" }] }),
      rowsRequest({
        filters: [{ field: "category", op: "in", values: ["nope"] }],
      }),
      rowsRequest({ search: "lamp" }),
      "request=not-json",
    ]) {
      const { status, body } = await getStorefront("rows", search);
      expect({ search, status }).toEqual({ search, status: 400 });
      expect((body as Problem).code).toBeString();
    }
  });

  test("row answers one item by its key, and null for a key no item holds", async () => {
    const first = (await getStorefront("rows", rowsRequest()))
      .body as PageResult;
    const wanted = first.rows[3];
    const found = await getStorefront("row", `key=${wanted.id}`);
    expect(found).toEqual({ status: 200, body: wanted });
    for (const key of ["999999999", "lamp", ""]) {
      const missing = await getStorefront("row", `key=${key}`);
      expect({ key, ...missing }).toEqual({ key, status: 200, body: null });
    }
  });

  test("an unreadable cursor answers 400 with invalid_cursor", async () => {
    const { status, body } = await getStorefront(
      "rows",
      rowsRequest({ cursor: "bogus" }),
    );
    expect(status).toBe(400);
    expect((body as Problem).code).toBe("invalid_cursor");
  });
});

describe("the catalog's text order", () => {
  test("the name index serves the code-point order every source sorts by", async () => {
    const client = new Client({
      connectionString: process.env.FILTER_GRID_DATABASE_URL,
    });
    await client.connect();
    try {
      const { rows } = await client.query<{ "QUERY PLAN": string }>(
        "EXPLAIN SELECT id FROM catalog_products ORDER BY name COLLATE pg_c_utf8, id LIMIT 25",
      );
      expect(rows.map((row) => row["QUERY PLAN"]).join("\n")).toContain(
        "catalog_products_name__id",
      );
    } finally {
      await client.end();
    }
  });
});

function connectAs(role: string): Client {
  return new Client({
    connectionString: process.env.FILTER_GRID_DATABASE_URL,
    options: `-c role=${role}`,
  });
}

async function readRefusal(client: Client, text: string) {
  return client.query(text).then(
    () => null,
    (error: { code?: string }) => error.code,
  );
}

describe("the grid_reader role", () => {
  test("reads the catalog, the orders table and its lookups, and not the orders view or the conformance table", async () => {
    const client = connectAs("grid_reader");
    await client.connect();
    try {
      for (const table of [
        "catalog_products",
        "orders",
        "order_assignees",
        "order_customers",
        "order_statuses",
        "order_status_transitions",
      ]) {
        const read = await client.query(`SELECT 1 FROM ${table} LIMIT 1`);
        expect({ table, rows: read.rows.length }).toEqual({ table, rows: 1 });
      }
      for (const table of ["orders_grid", "conformance_rows"]) {
        expect({
          table,
          refused: await readRefusal(client, `SELECT 1 FROM ${table} LIMIT 1`),
        }).toEqual({ table, refused: "42501" });
      }
      expect(await readRefusal(client, "SELECT move_orders('[]'::jsonb)")).toBe(
        "42501",
      );
    } finally {
      await client.end();
    }
  });
});

describe("the grid_writer role", () => {
  test("calls the orders' move and edit functions and reads no table", async () => {
    const client = connectAs("grid_writer");
    await client.connect();
    try {
      const rights = await client.query(
        "SELECT has_function_privilege('move_orders(jsonb)', 'EXECUTE') AS move, has_function_privilege('edit_orders(jsonb)', 'EXECUTE') AS edit",
      );
      expect(rights.rows[0]).toEqual({ move: true, edit: true });
      expect(await readRefusal(client, "SELECT 1 FROM orders LIMIT 1")).toBe(
        "42501",
      );
    } finally {
      await client.end();
    }
  });
});

describe("the anonymous role", () => {
  test("may read and call nothing", async () => {
    const client = new Client({
      connectionString: process.env.FILTER_GRID_DATABASE_URL,
    });
    await client.connect();
    try {
      const readable = await client.query(
        "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm', 'p') AND has_table_privilege('anonymous', c.oid, 'SELECT')",
      );
      expect(readable.rows).toEqual([]);
      const callable = await client.query(
        "SELECT has_function_privilege('anonymous', 'move_orders(jsonb)', 'EXECUTE') AS move",
      );
      expect(callable.rows[0]).toEqual({ move: false });
    } finally {
      await client.end();
    }
  });
});
