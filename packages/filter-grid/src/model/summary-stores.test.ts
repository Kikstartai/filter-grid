import { describe, expect, test } from "bun:test";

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
import { createFacetStore } from "./summary-stores.ts";

const SERVER: DataSourceCapabilities = {
  ...UNTIERED,
  holdsAllRows: false,
  allows: () => true,
  filterOps: {},
  sortFields: ["created_at"],
  searchFields: TEST_SEARCH_FIELDS,
};

describe("the facet store", () => {
  test("it asks only for the fields a mounted panel watches, and nothing with no panel", async () => {
    const asked: string[][] = [];
    const source = createTestSource(SERVER, {
      fetchFacets: async (_query, fields) => {
        asked.push(fields);
        return fields.map((field) => ({ field, value: "x", count: 1 }));
      },
    });
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const facets = createFacetStore(store, source);
    facets.subscribe(() => undefined);
    await settle();
    expect(asked).toEqual([]);
    const stopRegion = facets.watch("region");
    await settle();
    expect(asked).toEqual([["region"]]);
    const stopStatus = facets.watch("status");
    facets.watch("status");
    await settle();
    expect(asked).toEqual([["region"], ["status", "region"]]);
    stopRegion();
    stopStatus();
    store.dispatch({
      type: "setFilter",
      filter: { field: "name", op: "contains", value: "ann" },
      at: 0,
    });
    await settle();
    expect(asked).toEqual([["region"], ["status", "region"], ["status"]]);
  });
});
