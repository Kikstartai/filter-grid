import { describe, expect, test } from "bun:test";

import { createGridSource, type RowsRequest } from "./data-source.ts";
import type { GridRow } from "./grid-def.ts";
import { settle, TEST_DEF } from "./grid-def.fixture.ts";
import { createMemorySource } from "./memory-source.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore } from "./row-store.ts";
import { createSummaryStores } from "./summary-stores.ts";

const ROWS: GridRow[] = [
  { id: "a", status: "open", total: 100, number: 1 },
  { id: "b", status: "done", total: 200, number: 2 },
  { id: "c", status: "open", total: 300, number: 3 },
];

describe("the summary stores on a server source", () => {
  test("with the count and totals shown, a filter change is one getRows call that asks for both", async () => {
    const memory = createMemorySource(TEST_DEF, ROWS);
    const requests: RowsRequest[] = [];
    const source = createGridSource(TEST_DEF, {
      ...memory,
      getRows: (request, signal) => {
        requests.push(request);
        return memory.getRows(request, signal);
      },
    });
    expect(source.capabilities.holdsAllRows).toBe(false);
    const query = createQueryStore(
      TEST_DEF,
      source.capabilities,
      defaultQuery(TEST_DEF),
    );
    const rows = createRowStore(query, source, 50);
    const { count, total } = createSummaryStores(query, source, rows);
    rows.subscribe(() => undefined);
    count.subscribe(() => undefined);
    total.subscribe(() => undefined);
    await settle();
    requests.length = 0;
    query.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    await settle();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      limit: 50,
      includeCount: true,
      includeTotals: true,
    });
    expect(count.getState().result).toBe(2);
    expect(total.getState().result).toEqual([
      { field: "total", available: true, sum: 400, rows: 2 },
      { field: "number", available: true, sum: 4, rows: 2 },
    ]);
  });
});

interface Asked {
  request: RowsRequest;
  signal: AbortSignal;
}

function hang(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener("abort", () =>
      reject(new DOMException("aborted", "AbortError")),
    );
  });
}

function openSummaries(
  getRows: (
    request: RowsRequest,
    signal: AbortSignal,
    memory: ReturnType<typeof createMemorySource>,
  ) => ReturnType<ReturnType<typeof createMemorySource>["getRows"]>,
  withRows: boolean,
) {
  const memory = createMemorySource(TEST_DEF, ROWS);
  const source = createGridSource(TEST_DEF, {
    ...memory,
    getRows: (request, signal) => getRows(request, signal, memory),
  });
  const query = createQueryStore(
    TEST_DEF,
    source.capabilities,
    defaultQuery(TEST_DEF),
  );
  const rows = withRows ? createRowStore(query, source, 50) : null;
  rows?.subscribe(() => undefined);
  return { query, ...createSummaryStores(query, source, rows) };
}

describe("the summary stores' requests", () => {
  test("a summary read the filters moved past is aborted", async () => {
    const asked: Asked[] = [];
    const { query, count, total } = openSummaries((request, signal) => {
      asked.push({ request, signal });
      return hang(signal);
    }, false);
    count.subscribe(() => undefined);
    total.subscribe(() => undefined);
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0].request).toMatchObject({
      includeCount: true,
      includeTotals: true,
    });
    query.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    await settle();
    expect(asked).toHaveLength(2);
    expect(asked[0].signal.aborted).toBe(true);
    expect(asked[1].signal.aborted).toBe(false);
  });

  test("a request both summaries share is aborted only when both stop waiting", async () => {
    const asked: Asked[] = [];
    const { count, total } = openSummaries((request, signal) => {
      asked.push({ request, signal });
      return hang(signal);
    }, false);
    const leaveCount = count.subscribe(() => undefined);
    const leaveTotal = total.subscribe(() => undefined);
    await settle();
    expect(asked).toHaveLength(1);
    leaveCount();
    await settle();
    expect(asked[0].signal.aborted).toBe(false);
    leaveTotal();
    await settle();
    expect(asked[0].signal.aborted).toBe(true);
  });

  test("a refused summary is asked again on the next read, not answered from the refusal", async () => {
    let calls = 0;
    const { count } = openSummaries((request, signal, memory) => {
      calls += 1;
      if (calls === 1) {
        return Promise.reject(new Error("down"));
      }
      return memory.getRows(request, signal);
    }, false);
    count.subscribe(() => undefined);
    await settle();
    expect(count.getState().status).toBe("error");
    count.reload();
    await settle();
    expect(calls).toBe(2);
    expect(count.getState().result).toBe(3);
  });

  test("a first page that leaves out the count it was asked for falls back to the summary's own read", async () => {
    const asked: RowsRequest[] = [];
    const { query, count } = openSummaries(async (request, signal, memory) => {
      asked.push(request);
      const answer = await memory.getRows(request, signal);
      if (request.limit === 0 || !("rows" in answer)) {
        return answer;
      }
      return { rows: answer.rows, nextCursor: answer.nextCursor };
    }, true);
    count.subscribe(() => undefined);
    await settle();
    asked.length = 0;
    query.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    await settle();
    expect(
      asked.map((request) => [
        request.limit,
        request.includeCount,
        request.includeTotals,
      ]),
    ).toEqual([
      [50, true, false],
      [0, true, false],
    ]);
    expect(count.getState().result).toBe(2);
  });
});

describe("the summary stores' carried part", () => {
  test("a count the first page carries is dropped when the summaries were invalidated while the page was asked", async () => {
    const asked: RowsRequest[] = [];
    let release: () => void = () => undefined;
    const { query, count, invalidate } = openSummaries(
      async (request, signal, memory) => {
        asked.push(request);
        const answer = await memory.getRows(request, signal);
        if (request.limit === 0 || !("rows" in answer)) {
          return answer;
        }
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { ...answer, count: 999 };
      },
      true,
    );
    count.subscribe(() => undefined);
    await settle();
    release();
    await settle();
    asked.length = 0;
    query.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    await settle();
    invalidate();
    release();
    await settle();
    expect(
      asked.map((request) => [
        request.limit,
        request.includeCount,
        request.includeTotals,
      ]),
    ).toEqual([
      [50, true, false],
      [0, true, false],
    ]);
    expect(count.getState().result).toBe(2);
  });
});
