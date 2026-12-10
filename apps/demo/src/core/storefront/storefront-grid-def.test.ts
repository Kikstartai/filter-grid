import { describe, expect, test } from "bun:test";

import {
  defaultQuery,
  listGridFilters,
  toLiteralQuery,
  type QueryState,
} from "@kikstart/filter-grid";

import { STOREFRONT_GRID_DEF } from "./storefront-grid-def";

describe("storefront grid def", () => {
  // The storefront's server render reads no clock, so it prerenders; a filter that needs one breaks the dev-console spec.
  test("no filter it offers needs the clock to turn into literal filters", () => {
    const query: QueryState = {
      ...defaultQuery(STOREFRONT_GRID_DEF),
      filters: listGridFilters(STOREFRONT_GRID_DEF).flatMap(({ field }) => [
        { field, op: "in_period", period: "today" },
        { field, op: "eq", value: "2026-01-01" },
      ]),
    };
    expect(toLiteralQuery(STOREFRONT_GRID_DEF, query, null)).toBe(query);
  });
});
