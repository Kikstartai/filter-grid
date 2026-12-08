import { describe, expect, test } from "bun:test";
import { Client } from "pg";

import type { FacetCount, PageResult, Problem } from "@kikstart/filter-grid";

import { GET as getFacets } from "../src/app/api/storefront/facets/route";
import { GET as getRow } from "../src/app/api/storefront/row/route";
import { GET as getRows } from "../src/app/api/storefront/rows/route";
import { STOREFRONT_PAGE_SIZE } from "../src/core/storefront/storefront-grid-def";

const ROUTES = { rows: getRows, facets: getFacets, row: getRow };

async function getStorefront(
  read: keyof typeof ROUTES,
  search: string,
): Promise<{ status: number; body: unknown }> {
  const response = await ROUTES[read](
    new Request(`http://demo.test/api/storefront/${read}?${search}`),
  );
  return { status: response.status, body: await response.json() };
}

describe("GET /api/storefront", () => {
  test("rows answers the first page and a cursor that continues it", async () => {
    const first = await getStorefront("rows", "");
    expect(first.status).toBe(200);
    const page = first.body as PageResult;
    expect(page.rows).toHaveLength(STOREFRONT_PAGE_SIZE);
    expect(page.nextCursor).not.toBeNull();
    const next = await getStorefront(
      "rows",
      new URLSearchParams({ cursor: String(page.nextCursor) }).toString(),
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
      "f.category.in=lighting",
    );
    expect(status).toBe(200);
    const categories = new Set(
      (body as PageResult).rows.map((row) => row.category),
    );
    expect(categories).toEqual(new Set(["lighting"]));
  });

  test("facets answers a count for each category", async () => {
    const { status, body } = await getStorefront("facets", "facet=category");
    expect(status).toBe(200);
    const values = (body as FacetCount[]).map((facet) => facet.value).sort();
    expect(values).toEqual([
      "decor",
      "furniture",
      "kitchen",
      "lighting",
      "textiles",
    ]);
  });

  test("a query the storefront cannot run answers 400 with a problem", async () => {
    for (const search of ["f.stock.gt=1", "f.category.in=nope", "q=lamp"]) {
      const { status, body } = await getStorefront("rows", search);
      expect({ search, status }).toEqual({ search, status: 400 });
      expect((body as Problem).code).toBeString();
    }
  });

  test("row answers one item by its key, and null for a key no item holds", async () => {
    const first = (await getStorefront("rows", "")).body as PageResult;
    const wanted = first.rows[3];
    const found = await getStorefront("row", `key=${wanted.id}`);
    expect(found).toEqual({ status: 200, body: wanted });
    for (const key of ["999999999", "lamp", ""]) {
      const missing = await getStorefront("row", `key=${key}`);
      expect({ key, ...missing }).toEqual({ key, status: 200, body: null });
    }
  });

  test("an unreadable cursor answers 400 with invalid_cursor", async () => {
    const { status, body } = await getStorefront("rows", "cursor=bogus");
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

describe("the grid_reader role", () => {
  test("reads the catalog and none of the orders views", async () => {
    const client = new Client({
      connectionString: process.env.FILTER_GRID_DATABASE_URL,
      options: "-c role=grid_reader",
    });
    await client.connect();
    try {
      const catalog = await client.query(
        "SELECT count(*)::int AS n FROM catalog_products",
      );
      expect(catalog.rows[0].n).toBeGreaterThan(0);
      for (const relation of [
        "orders_grid",
        "order_customers",
        "order_status_transitions",
        "conformance_rows",
      ]) {
        const refused = await client
          .query(`SELECT 1 FROM ${relation} LIMIT 1`)
          .then(
            () => null,
            (error: { code?: string }) => error.code,
          );
        expect({ relation, refused }).toEqual({ relation, refused: "42501" });
      }
    } finally {
      await client.end();
    }
  });
});

describe("the anonymous role", () => {
  test("reads the orders views, their lookups and the conformance tables, and not the catalog", async () => {
    const client = new Client({
      connectionString: process.env.FILTER_GRID_DATABASE_URL,
    });
    await client.connect();
    try {
      const readable = await client.query(
        "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm', 'p') AND has_table_privilege('anonymous', c.oid, 'SELECT') ORDER BY c.relname",
      );
      expect(readable.rows.map((row) => row.relname)).toEqual([
        "conformance_group_rows",
        "conformance_rows",
        "order_customers",
        "order_status_transitions",
        "order_statuses",
        "orders_grid",
      ]);
    } finally {
      await client.end();
    }
  });
});
