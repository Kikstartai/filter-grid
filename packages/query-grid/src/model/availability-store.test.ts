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
import { createAvailabilityStore } from "./availability-store.ts";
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
  const availability = createAvailabilityStore(query, rows, source);
  return { query, rows, availability, pages: () => pages };
}

describe("the availability store", () => {
  test("watching the rows does not start them", async () => {
    const grid = createGrid();
    grid.availability.start();
    await settle();
    expect(grid.pages()).toBe(0);
    expect(grid.availability.getState().allSearchMatchesLoaded).toBe(false);
  });

  test("it derives the loaded search from the rows and keeps its reference while nothing changes", async () => {
    const grid = createGrid();
    grid.availability.start();
    const before = grid.availability.getState();
    grid.rows.subscribe(() => undefined);
    expect(grid.availability.getState()).toBe(before);
    await settle();
    const loaded = grid.availability.getState();
    expect(loaded.allSearchMatchesLoaded).toBe(true);
    grid.rows.patchRow("a", { total: 3 });
    expect(grid.availability.getState()).toBe(loaded);
    grid.query.dispatch({ type: "clearSearch" }, loaded);
    expect(grid.availability.getState().allSearchMatchesLoaded).toBe(false);
  });
});
