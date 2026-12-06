import { describe, expect, test } from "bun:test";

import { listGridFilters } from "@kikstart/filter-grid";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

describe("orders grid def", () => {
  test("the browser def is plain data and names no table", () => {
    expect(JSON.parse(JSON.stringify(ORDERS_GRID_DEF))).toEqual(
      ORDERS_GRID_DEF,
    );
    expect("table" in ORDERS_GRID_DEF).toBe(false);
    expect("relation" in ORDERS_GRID_DEF).toBe(false);
  });

  test("every filter entry names a field of the grid", () => {
    const keys = new Set(ORDERS_GRID_DEF.fields.map((field) => field.key));
    expect(listGridFilters(ORDERS_GRID_DEF)).toHaveLength(
      ORDERS_GRID_DEF.filters.length,
    );
    for (const filter of listGridFilters(ORDERS_GRID_DEF)) {
      expect(keys.has(filter.field)).toBe(true);
    }
  });
});
