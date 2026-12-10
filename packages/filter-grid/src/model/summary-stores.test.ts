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
      want: { count: true, totals: true },
    });
    expect(count.getState().result).toBe(2);
    expect(total.getState().result).toEqual([
      { field: "total", available: true, sum: 400, rows: 2 },
      { field: "number", available: true, sum: 4, rows: 2 },
    ]);
  });
});
