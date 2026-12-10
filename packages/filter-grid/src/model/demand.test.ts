import { describe, expect, test } from "bun:test";

import { createBoardStore, getLaneQueries, type BoardStore } from "./board.ts";
import { ALL_FEATURES, type DataSource } from "./data-source.ts";
import type { GridRow } from "./grid-def.ts";
import { createTestSource, settle, TEST_DEF } from "./grid-def.fixture.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { SourceError } from "./problems.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRefusalStore } from "./refusal.ts";
import { createRowStore } from "./row-store.ts";
import { createStore } from "./store.ts";
import { createSummaryStores } from "./summary-stores.ts";

const CAPABILITIES = listGridCapabilities(TEST_DEF);
const BASE = defaultQuery(TEST_DEF);
const ROWS: GridRow[] = [
  { id: "a", status: "open" },
  { id: "b", status: "done" },
];
const OPEN = {
  type: "setFilter" as const,
  filter: { field: "status", op: "in" as const, values: ["open"] },
};

interface Calls {
  pages: number;
  counts: number;
  lanes: number;
}

function createSource(calls: Calls, refuseLanes = false): DataSource {
  return createTestSource(CAPABILITIES, {
    fetchPage: async () => {
      calls.pages += 1;
      return { rows: ROWS, nextCursor: null };
    },
    fetchSummary: async () => {
      calls.counts += 1;
      return { count: ROWS.length };
    },
    fetchLanes: async (_query, lanes) => {
      calls.lanes += 1;
      if (refuseLanes) {
        throw new SourceError("query_timeout");
      }
      return {
        lanes: lanes.map((lane) => ({ lane, rows: [], nextCursor: null })),
      };
    },
  });
}

function never(): void {
  return;
}

describe("a row store", () => {
  test("loads only while read: a change no one reads asks nothing, and the next reader loads the query once", async () => {
    const calls: Calls = { pages: 0, counts: 0, lanes: 0 };
    const query = createQueryStore(TEST_DEF, CAPABILITIES, BASE);
    const rows = createRowStore(query, createSource(calls), 50);
    const leave = rows.subscribe(never);
    await settle();
    expect(calls.pages).toBe(1);
    leave();
    await settle();
    query.dispatch(OPEN);
    await settle();
    expect(calls.pages).toBe(1);
    const again = rows.subscribe(never);
    await settle();
    expect(calls.pages).toBe(2);
    expect(rows.getState().query.filters).toEqual([OPEN.filter]);
    again();
    rows.subscribe(never);
    await settle();
    expect(calls.pages).toBe(2);
  });

  test("a load the last reader leaves is aborted and asked again by the next", async () => {
    let aborted = 0;
    let asked = 0;
    const source = createTestSource(CAPABILITIES, {
      fetchPage: (_query, _limit, signal) => {
        asked += 1;
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted += 1;
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      },
    });
    const query = createQueryStore(TEST_DEF, CAPABILITIES, BASE);
    const rows = createRowStore(query, source, 50);
    rows.subscribe(never)();
    await settle();
    expect(aborted).toBe(1);
    expect(rows.getState().status).toBe("idle");
    rows.subscribe(never);
    await settle();
    expect(asked).toBe(2);
  });

  test("a reader handed over in the same tick, as one layout replaces another, keeps the load in flight", async () => {
    let aborted = 0;
    let asked = 0;
    const source = createTestSource(CAPABILITIES, {
      fetchPage: (_query, _limit, signal) => {
        asked += 1;
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted += 1;
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      },
    });
    const query = createQueryStore(TEST_DEF, CAPABILITIES, BASE);
    const rows = createRowStore(query, source, 50);
    rows.subscribe(never)();
    rows.subscribe(never);
    await settle();
    expect(aborted).toBe(0);
    expect(asked).toBe(1);
  });
});

describe("a summary", () => {
  test("loads only while read, and finds its answer again where the query has not moved", async () => {
    const calls: Calls = { pages: 0, counts: 0, lanes: 0 };
    const query = createQueryStore(TEST_DEF, CAPABILITIES, BASE);
    const { count } = createSummaryStores(query, createSource(calls), null);
    const leave = count.subscribe(never);
    await settle();
    expect(calls.counts).toBe(1);
    leave();
    count.subscribe(never)();
    await settle();
    expect(calls.counts).toBe(1);
    query.dispatch(OPEN);
    await settle();
    expect(calls.counts).toBe(1);
    count.subscribe(never);
    await settle();
    expect(calls.counts).toBe(2);
  });
});

describe("the refusal the summaries read", () => {
  function openBoard(source: DataSource): BoardStore {
    const queries = getLaneQueries(TEST_DEF, BASE, {
      capabilities: CAPABILITIES,
      features: ALL_FEATURES,
    });
    if (!queries) {
      throw new Error("the test def has a board");
    }
    return createBoardStore(TEST_DEF, source, queries, []);
  }

  test("on the board is the board's own, and reading it never reads the table's rows", async () => {
    const calls: Calls = { pages: 0, counts: 0, lanes: 0 };
    const source = createSource(calls, true);
    const query = createQueryStore(TEST_DEF, CAPABILITIES, BASE, "board");
    const rows = createRowStore(query, source, 500);
    const slot = createStore<BoardStore | null>(null);
    const refusal = createRefusalStore(query, rows, {
      get: slot.get,
      watch: slot.subscribe,
    });
    let heard = 0;
    refusal.subscribe(() => {
      heard += 1;
    });
    expect(refusal.get()).toBe(false);
    const board = openBoard(source);
    board.subscribe(never);
    slot.set(board);
    await settle();
    expect(calls.lanes).toBe(1);
    expect(refusal.get()).toBe(true);
    expect(heard).toBeGreaterThan(0);
    expect(calls.pages).toBe(0);
  });

  test("on the table is the row store's, watched without loading", async () => {
    const calls: Calls = { pages: 0, counts: 0, lanes: 0 };
    const query = createQueryStore(TEST_DEF, CAPABILITIES, BASE);
    const rows = createRowStore(
      query,
      createTestSource(CAPABILITIES, {
        fetchPage: async () => {
          calls.pages += 1;
          throw new SourceError("query_timeout");
        },
      }),
      50,
    );
    const empty = createStore<BoardStore | null>(null);
    const refusal = createRefusalStore(query, rows, {
      get: empty.get,
      watch: empty.subscribe,
    });
    refusal.subscribe(never);
    await settle();
    expect(calls.pages).toBe(0);
    rows.subscribe(never);
    await settle();
    expect(calls.pages).toBe(1);
    expect(refusal.get()).toBe(true);
  });
});
