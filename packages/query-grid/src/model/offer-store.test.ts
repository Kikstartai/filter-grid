import { describe, expect, test } from "bun:test";

import type { DataSourceCapabilities } from "./capabilities.ts";
import type { GridRow } from "./grid-def.ts";
import {
  createTestSource,
  settle,
  TEST_DEF,
  TEST_SEARCH_FIELDS,
  UNTIERED,
} from "./grid-def.fixture.ts";
import { createOfferStore } from "./offer-store.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore } from "./row-store.ts";

const SERVER: DataSourceCapabilities = {
  ...UNTIERED,
  holdsAllRows: false,
  searchIsOrdered: false,
  canRun: () => true,
  filterOps: {},
  sortFields: ["total"],
  searchFields: TEST_SEARCH_FIELDS,
  isFacetCountExact: () => true,
};

const ROWS: GridRow[] = [
  { id: "a", total: 2 },
  { id: "b", total: 1 },
];

function createGrid() {
  let pages = 0;
  const source = createTestSource(SERVER, {
    fetchPage: async () => {
      pages += 1;
      return { rows: ROWS, nextCursor: null, hasNext: false };
    },
  });
  const query = createQueryStore(TEST_DEF, SERVER, {
    ...defaultQuery(TEST_DEF),
    search: "abc",
  });
  const rows = createRowStore(query, source, 50);
  const offer = createOfferStore(query, rows, source);
  return { query, rows, offer, pages: () => pages };
}

describe("the offer store", () => {
  test("watching the rows does not start them", async () => {
    const grid = createGrid();
    grid.offer.start();
    await settle();
    expect(grid.pages()).toBe(0);
    expect(grid.offer.getState().allSearchMatchesLoaded).toBe(false);
  });

  test("it derives the loaded search from the rows and keeps its reference while nothing changes", async () => {
    const grid = createGrid();
    grid.offer.start();
    const before = grid.offer.getState();
    grid.rows.subscribe(() => undefined);
    expect(grid.offer.getState()).toBe(before);
    await settle();
    const loaded = grid.offer.getState();
    expect(loaded.allSearchMatchesLoaded).toBe(true);
    grid.rows.patchRow("a", { total: 3 });
    expect(grid.offer.getState()).toBe(loaded);
    grid.query.dispatch({ type: "clearSearch" }, loaded);
    expect(grid.offer.getState().allSearchMatchesLoaded).toBe(false);
  });
});
