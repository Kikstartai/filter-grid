import { describe, expect, mock, test } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";

import {
  CSV_BOM,
  defaultQuery,
  encodeQuery,
  type Filter,
  type GridRow,
  type QueryState,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { ORDERS_GRID_DEF } from "../src/core/orders/orders-grid-def";
import { createDemoPool } from "../src/lib/db/pool";
import { orders } from "../src/lib/db/schema";

const calls: string[] = [];
const reader = drizzle({
  client: createDemoPool(
    process.env.FILTER_GRID_DATABASE_URL,
    30_000,
    "grid_reader",
  ),
  logger: { logQuery: (text) => calls.push(text) },
});
mock.module("../src/lib/db/drizzle", () => ({ getReaderDb: () => reader }));
const { answerOrdersExport } =
  await import("../src/core/orders/orders-export-server");
const signal = new AbortController().signal;
const BASE = defaultQuery(ORDERS_GRID_DEF);
const COLUMNS = [
  "total",
  "item_count",
  "average_item",
  "order_number",
  "customer_name",
  "created_at",
];

function anyOf(field: string, ...values: string[]): Filter {
  return { field, op: "in", values };
}

async function getExport(query: QueryState, columns: string[]) {
  const params = encodeQuery(ORDERS_GRID_DEF, query);
  params.set("columns", columns.join(","));
  return answerOrdersExport(
    new Request(`http://demo.test/api/orders/export?${params}`),
  );
}

// The memory source downloads its file, so its text is read from the file it hands the browser.
async function readMemoryExport(
  rows: GridRow[],
  query: QueryState,
  columns: string[],
): Promise<string> {
  const files: Blob[] = [];
  const created = URL.createObjectURL;
  const revoked = URL.revokeObjectURL;
  const link = { click: () => undefined, remove: () => undefined };
  URL.createObjectURL = (blob: Blob) => {
    files.push(blob);
    return "blob:memory";
  };
  URL.revokeObjectURL = () => undefined;
  Object.assign(globalThis, {
    document: {
      createElement: () => link,
      body: { append: () => undefined },
    },
  });
  try {
    await createMemorySource(ORDERS_GRID_DEF, rows).export(
      { ...query, columns, fileName: "orders.csv" },
      signal,
    );
  } finally {
    URL.createObjectURL = created;
    URL.revokeObjectURL = revoked;
    Reflect.deleteProperty(globalThis, "document");
  }
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(
    await files[0].arrayBuffer(),
  );
}

describe("GET /api/orders/export", () => {
  test("a small filtered set is the memory source's file, from one statement", async () => {
    const wider: QueryState = {
      ...BASE,
      filters: [
        anyOf("status_code", "failed"),
        anyOf("channel", "phone", "api"),
      ],
    };
    const held = await drizzlePaginate(reader, orders, ORDERS_GRID_DEF, {
      ...wider,
      limit: 1000,
    });
    const rows = "rows" in held ? held.rows : [];
    expect(rows.length).toBeGreaterThan(0);
    const small: QueryState = {
      ...BASE,
      filters: [anyOf("status_code", "failed"), anyOf("channel", "phone")],
      sort: [{ field: "total", direction: "desc" }],
    };
    calls.length = 0;
    const response = await getExport(small, COLUMNS);
    expect(calls).toHaveLength(1);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/csv; charset=utf-8",
    );
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      await response.arrayBuffer(),
    );
    expect(text.startsWith(CSV_BOM)).toBe(true);
    const lines = text.trimEnd().split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]).toBe(
      `${CSV_BOM}"Total","Items","Avg. item","Order","Customer","Created"`,
    );
    const [total, items, average] = lines[1].split(",");
    expect(Number(average)).toBeCloseTo(Number(total) / Number(items), 2);
    expect(text).toBe(await readMemoryExport(rows, small, COLUMNS));
  }, 60_000);

  test("the whole orders table is refused export_too_large after one statement", async () => {
    calls.length = 0;
    const response = await getExport(BASE, COLUMNS);
    expect(calls).toHaveLength(1);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      code: "export_too_large",
      params: { limit: 1000 },
    });
  }, 60_000);

  test("a column that names no field is refused", async () => {
    calls.length = 0;
    const response = await getExport(BASE, ["order_number", "nothing"]);
    expect(calls).toHaveLength(0);
    expect(await response.json()).toEqual({
      code: "unknown_field",
      params: { field: "nothing" },
    });
    const empty = await getExport(BASE, []);
    expect(await empty.json()).toEqual({
      code: "unknown_field",
      params: { field: "columns" },
    });
  });
});
