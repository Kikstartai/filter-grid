import { describe, expect, test } from "bun:test";
import { Client } from "pg";

import type { FacetCount, PageResult, Problem } from "@kikstart/filter-grid";

import { GET } from "../src/app/api/storefront/[read]/route";

async function getStorefront(
  read: string,
  search: string,
): Promise<{ status: number; body: unknown }> {
  const response = await GET(
    new Request(`http://demo.test/api/storefront/${read}?${search}`),
    { params: Promise.resolve({ read }) },
  );
  return { status: response.status, body: await response.json() };
}

describe("GET /api/storefront", () => {
  test("rows answers the first page and a cursor that continues it", async () => {
    const first = await getStorefront("rows", "");
    expect(first.status).toBe(200);
    const page = first.body as PageResult;
    expect(page.rows).toHaveLength(24);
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
    const { status, body } = await getStorefront("facets", "");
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

  test("a refusal from the source answers its problem", async () => {
    const { status, body } = await getStorefront("rows", "cursor=bogus");
    expect(status).toBe(422);
    expect((body as Problem).code).toBe("invalid_cursor");
  });

  test("an unknown read answers 404", async () => {
    const { status } = await getStorefront("totals", "");
    expect(status).toBe(404);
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
