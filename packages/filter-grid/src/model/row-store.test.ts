import { describe, expect, test } from "bun:test";

import { ALL_FEATURES, type DataSource } from "./data-source.ts";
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
import { SourceError } from "./problems.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore } from "./row-store.ts";
import { createCountStore } from "./summary-stores.ts";

const SERVER: DataSourceCapabilities = {
  ...UNTIERED,
  holdsAllRows: false,
  allows: () => true,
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
  counts: QueryState[];
}

function createSource(calls: Calls): DataSource {
  return createTestSource(SERVER, {
    fetchPage: async (query) => {
      calls.pages.push(query);
      return { rows: ROWS, nextCursor: null };
    },
    fetchCount: async (query) => {
      calls.counts.push(query);
      return 3;
    },
  });
}

describe("the row store", () => {
  test("a refused first page keeps the rows already shown and holds the problem; an abort holds nothing", async () => {
    let refuse = false;
    const source = createTestSource(SERVER, {
      fetchPage: async (_query, _limit, signal) => {
        if (refuse) {
          return Promise.reject(
            new SourceError("filter_not_indexed", { field: "note" }),
          );
        }
        if (signal.aborted) {
          throw new DOMException("aborted", "AbortError");
        }
        return { rows: ROWS, nextCursor: "next" };
      },
    });
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const rowStore = createRowStore(store, source, 50);
    rowStore.subscribe(() => undefined);
    await settle();
    expect(rowStore.getState().rows).toEqual(ROWS);
    refuse = true;
    store.dispatch({ type: "setSort", field: "total", direction: "asc" });
    await settle();
    expect(rowStore.getState()).toMatchObject({
      rows: ROWS,
      status: "error",
      hasNext: false,
      error: { code: "filter_not_indexed", params: { field: "note" } },
    });
    rowStore.loadMore();
    await settle();
    expect(rowStore.getState().status).toBe("error");
  });

  test("a request the next change aborts never shows a problem, whatever it throws", async () => {
    const source = createTestSource(SERVER, {
      fetchPage: (_query, _limit, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () =>
            reject(new SourceError("request_failed", { status: 499 })),
          );
        }),
    });
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const rowStore = createRowStore(store, source, 50);
    rowStore.subscribe(() => undefined);
    store.dispatch({ type: "setSort", field: "total", direction: "asc" });
    await settle();
    expect(rowStore.getState().error).toBeNull();
  });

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

  test("a batch that changes the search, the sort and a filter fetches one first page", async () => {
    const calls: Calls = { pages: [], counts: [] };
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const rowStore = createRowStore(store, createSource(calls), 50);
    rowStore.subscribe(() => undefined);
    await settle();
    store.dispatch({
      type: "batch",
      actions: [
        { type: "setSearch", value: "abc" },
        { type: "setSort", field: "total", direction: "asc" },
        { type: "reset" },
        {
          type: "setFilter",
          filter: { field: "status", op: "in", values: ["open"] },
        },
      ],
    });
    await settle();
    expect(calls.pages).toHaveLength(2);
    expect(calls.pages[1].filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
    ]);
  });
});

describe("the count store on the shared resource", () => {
  test("it loads on the first subscriber and follows the filters, not the sort", async () => {
    const calls: Calls = { pages: [], counts: [] };
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const counts = createCountStore(store, createSource(calls));
    expect(calls.counts).toEqual([]);
    expect(counts.getState().loaded).toBe(false);
    counts.subscribe(() => undefined);
    await settle();
    expect(counts.getState().loaded).toBe(true);
    expect(counts.getState().result).toBe(3);
    store.dispatch({ type: "setSort", field: "total", direction: "asc" });
    await settle();
    expect(calls.counts).toHaveLength(1);
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    expect(counts.getState().result).toBeNull();
    await settle();
    expect(calls.counts).toHaveLength(2);
  });

  test("without a count function the count asks for nothing", async () => {
    const calls: Calls = { pages: [], counts: [] };
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const counts = createCountStore(store, {
      ...createSource(calls),
      features: { ...ALL_FEATURES, count: false },
    });
    counts.subscribe(() => undefined);
    await settle();
    expect(calls.counts).toEqual([]);
    expect(counts.getState().result).toBeNull();
  });
});

describe("the summaries' gate", () => {
  test("settled waits for the first page, and answers at once when nothing reads rows", async () => {
    let release: () => void = () => undefined;
    const source = createTestSource(SERVER, {
      fetchPage: () =>
        new Promise((resolve) => {
          release = () => resolve({ rows: ROWS, nextCursor: null });
        }),
    });
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const idle = createRowStore(store, source, 50);
    await idle.settled();
    const rowStore = createRowStore(store, source, 50);
    rowStore.subscribe(() => undefined);
    let done = false;
    const waiting = rowStore.settled().then(() => {
      done = true;
    });
    await settle();
    await settle();
    expect(done).toBe(false);
    release();
    await waiting;
    expect(done).toBe(true);
  });

  test("a refused first page answers false, so a summary asks nothing and holds no stale result", async () => {
    const calls: Calls = { pages: [], counts: [] };
    let refuse = false;
    const source = createTestSource(SERVER, {
      fetchPage: async () => {
        if (refuse) {
          throw new SourceError("filter_not_indexed", { field: "note" });
        }
        return { rows: ROWS, nextCursor: null };
      },
      fetchCount: async (query) => {
        calls.counts.push(query);
        return 3;
      },
    });
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const rowStore = createRowStore(store, source, 50);
    rowStore.subscribe(() => undefined);
    const counts = createCountStore(store, source, rowStore.settled);
    counts.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(counts.getState().result).toEqual(3);
    refuse = true;
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["done"] },
      at: 0,
    });
    expect(await rowStore.settled()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(calls.counts).toHaveLength(1);
    expect(counts.getState()).toMatchObject({
      result: null,
      status: "idle",
      loaded: false,
    });
  });
});

describe("the rows a refusal keeps", () => {
  test("are the last answered query's, even when it answered none", async () => {
    let answer: "rows" | "none" | "refuse" = "rows";
    const source = createTestSource(SERVER, {
      fetchPage: async () => {
        if (answer === "refuse") {
          throw new SourceError("filter_not_indexed", { field: "note" });
        }
        return { rows: answer === "rows" ? ROWS : [], nextCursor: null };
      },
    });
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const rowStore = createRowStore(store, source, 50);
    rowStore.subscribe(() => undefined);
    await settle();
    answer = "none";
    store.dispatch({ type: "setSort", field: "total", direction: "asc" });
    await settle();
    answer = "refuse";
    store.dispatch({ type: "setSort", field: "total", direction: "desc" });
    await settle();
    expect(rowStore.getState()).toMatchObject({
      rows: [],
      pages: 1,
      status: "error",
    });
  });
});

describe("a row store given the server's first page", () => {
  test("it holds that page before anything subscribes, and the first fetch is the next page", async () => {
    const calls: Calls = { pages: [], counts: [] };
    const query = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const rows = createRowStore(query, createSource(calls), 2, {
      rows: ROWS.slice(0, 2),
      nextCursor: "next",
    });
    expect(rows.getState()).toMatchObject({
      rows: ROWS.slice(0, 2),
      status: "idle",
      hasNext: true,
      nextCursor: "next",
      pages: 1,
    });
    rows.subscribe(() => undefined);
    await settle();
    expect(calls.pages).toEqual([]);
    rows.loadMore();
    await settle();
    expect(calls.pages.map((page) => page.cursor)).toEqual(["next"]);
    expect(rows.getState()).toMatchObject({
      rows: [...ROWS.slice(0, 2), ...ROWS],
      hasNext: false,
      nextCursor: null,
      pages: 2,
    });
  });

  test("loading more after a refused later page asks for nothing, and a retry asks for the same page once", async () => {
    const calls: Calls = { pages: [], counts: [] };
    let refuse = true;
    const query = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const source = createTestSource(SERVER, {
      fetchPage: async (state) => {
        calls.pages.push(state);
        if (refuse) {
          throw new SourceError("query_timeout", {});
        }
        return { rows: ROWS, nextCursor: null };
      },
    });
    const rows = createRowStore(query, source, 2, {
      rows: ROWS.slice(0, 2),
      nextCursor: "next",
    });
    rows.subscribe(() => undefined);
    rows.loadMore();
    await settle();
    expect(rows.getState()).toMatchObject({
      status: "error",
      hasNext: true,
      pages: 1,
    });
    refuse = false;
    rows.loadMore();
    await settle();
    expect(calls.pages).toHaveLength(1);
    rows.retry();
    rows.retry();
    await settle();
    expect(calls.pages.map((page) => page.cursor)).toEqual(["next", "next"]);
    expect(rows.getState()).toMatchObject({
      status: "idle",
      error: null,
      hasNext: false,
      pages: 2,
    });
  });
});
