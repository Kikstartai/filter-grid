import { describe, expect, test } from "bun:test";

import type { DataSource } from "./data-source.ts";
import type { GridRow } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import {
  createTestSource,
  settle,
  TEST_DEF,
  TEST_SEARCH_FIELDS,
  UNTIERED,
} from "./grid-def.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore } from "./row-store.ts";
import { createCountStore } from "./summary-stores.ts";

const SERVER: DataSourceCapabilities = {
  ...UNTIERED,
  holdsAllRows: false,
  canRun: () => true,
  filterOps: {},
  sortFields: ["created_at", "total"],
  searchFields: TEST_SEARCH_FIELDS,
};

const ROWS: GridRow[] = [
  { id: "a", total: 300 },
  { id: "b", total: 100 },
  { id: "c", total: 200 },
];

interface Calls {
  pages: QueryState[];
  counts: boolean[];
}

function createSource(calls: Calls): DataSource {
  return createTestSource(SERVER, {
    fetchPage: async (query) => {
      calls.pages.push(query);
      return { rows: ROWS, nextCursor: null, hasNext: false };
    },
    fetchCount: async (_query, exact) => {
      calls.counts.push(exact);
      return { count: 3, capped: !exact, source: exact ? "exact" : "capped" };
    },
  });
}

describe("the row store", () => {
  test("a search and a sort each fetch the server's next first page", async () => {
    const calls: Calls = { pages: [], counts: [] };
    const store = createQueryStore(TEST_DEF, SERVER, {
      ...defaultQuery(TEST_DEF),
      search: "abc",
    });
    const rowStore = createRowStore(store, createSource(calls), 50);
    rowStore.subscribe(() => undefined);
    await settle();
    expect(calls.pages).toHaveLength(1);
    store.dispatch({ type: "setSort", field: "total", direction: "asc" });
    await settle();
    expect(calls.pages).toHaveLength(2);
    expect(calls.pages[1]).toMatchObject({
      search: "abc",
      sort: [{ field: "total", direction: "asc" }],
    });
    expect(rowStore.getState().rows.map((row) => row.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    store.dispatch({ type: "clearSearch" });
    await settle();
    expect(calls.pages).toHaveLength(3);
    expect(rowStore.getState().query.search).toBeNull();
  });
});

describe("the count store on the shared resource", () => {
  test("it loads on the first subscriber, follows the filters, and refines to exact in place", async () => {
    const calls: Calls = { pages: [], counts: [] };
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const counts = createCountStore(store, createSource(calls));
    expect(calls.counts).toEqual([]);
    expect(counts.getState().loaded).toBe(false);
    counts.subscribe(() => undefined);
    await settle();
    expect(counts.getState().loaded).toBe(true);
    expect(counts.getState().result).toEqual({
      count: 3,
      capped: true,
      source: "capped",
    });
    store.dispatch({ type: "setSort", field: "total", direction: "asc" });
    await settle();
    expect(calls.counts).toEqual([false]);
    counts.requestExact();
    expect(counts.getState().result?.source).toBe("capped");
    await settle();
    expect(counts.getState().result?.source).toBe("exact");
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "any_of", values: ["open"] },
    });
    expect(counts.getState().result).toBeNull();
    await settle();
    expect(calls.counts).toEqual([false, true, false]);
  });

  test("with every operation not allowed, Exact count asks for nothing", async () => {
    const calls: Calls = { pages: [], counts: [] };
    const off = { ...SERVER, allowsAllOperations: false };
    const store = createQueryStore(TEST_DEF, off, defaultQuery(TEST_DEF));
    const counts = createCountStore(store, {
      ...createSource(calls),
      capabilities: off,
    });
    counts.subscribe(() => undefined);
    await settle();
    counts.requestExact();
    await settle();
    expect(calls.counts).toEqual([false]);
  });
});
