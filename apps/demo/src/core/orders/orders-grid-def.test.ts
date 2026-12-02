import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";

import {
  decodeQuery,
  defaultQuery,
  toLiteralQuery,
} from "@kikstart/filter-grid";

import {
  listGridIndexes,
  validateIndexedFields,
  type IndexDef,
} from "@/server/grid/server-def";

import { listSortDefs } from "@kikstart/filter-grid";

import { ORDER_FILTERS } from "./orders-filters";
import { ORDERS_GRID_DEF } from "./orders-grid-def";
import { ORDERS_SERVER_DEF } from "./orders-server-def";

const BASE = defaultQuery(ORDERS_GRID_DEF);
const MIGRATION = readFileSync(
  join(import.meta.dir, "../../../db/migrations/0003_orders_indexes.sql"),
  "utf8",
);

function toIndexSql(index: IndexDef): string {
  if ("text" in index) {
    return `USING gin (${index.text} gin_trgm_ops)`;
  }
  if ("array" in index) {
    return `USING gin (${index.array})`;
  }
  return `USING btree (${[...index.filter, ...index.sort, "id"].join(", ")})`;
}

function query(search: string) {
  return toLiteralQuery(
    ORDERS_GRID_DEF,
    decodeQuery(ORDERS_GRID_DEF, new URLSearchParams(search)),
    null,
  );
}

describe("orders grid def", () => {
  test("the browser def is plain data and names no table or index", () => {
    expect(JSON.parse(JSON.stringify(ORDERS_GRID_DEF))).toEqual(
      ORDERS_GRID_DEF,
    );
    expect("table" in ORDERS_GRID_DEF).toBe(false);
    expect("indexes" in ORDERS_GRID_DEF).toBe(false);
  });

  test("every index the demo declares, the manual order's included, is built by the plain migration", () => {
    for (const index of listGridIndexes(ORDERS_SERVER_DEF)) {
      expect([index, MIGRATION.includes(toIndexSql(index))]).toEqual([
        index,
        true,
      ]);
    }
  });

  test("every filter def and every sortable field names a field of the grid", () => {
    const keys = new Set(ORDERS_GRID_DEF.fields.map((field) => field.key));
    for (const def of [
      ...ORDER_FILTERS,
      ...listSortDefs(ORDERS_GRID_DEF, []),
    ]) {
      expect([def.name, keys.has(def.name)]).toEqual([def.name, true]);
    }
  });

  test("the index check passes the default query and every sortable field", () => {
    expect(validateIndexedFields(ORDERS_SERVER_DEF, BASE)).toBeNull();
    for (const sort of listSortDefs(ORDERS_GRID_DEF, [])) {
      expect(
        validateIndexedFields(ORDERS_SERVER_DEF, {
          ...BASE,
          sort: [{ field: sort.name, direction: "asc" }],
        }),
      ).toBeNull();
    }
  });

  test("a filter on a field some index names passes, whatever the operator or how many fields", () => {
    expect(
      validateIndexedFields(
        ORDERS_SERVER_DEF,
        query(
          "f.status_code.none_of=paid&f.region.not_equals=x&f.customer_name.contains=smi&match=any&q=acme&sort=total.asc",
        ),
      ),
    ).toBeNull();
  });

  test("a filter on a field no index names, and a sort no index sorts by, are refused with the field", () => {
    expect(
      validateIndexedFields(ORDERS_SERVER_DEF, query("f.note.contains=gift")),
    ).toEqual({
      code: "filter_not_indexed",
      params: { field: "note" },
    });
    expect(
      validateIndexedFields(ORDERS_SERVER_DEF, query("sort=order_number.asc")),
    ).toEqual({
      code: "sort_not_indexed",
      params: { field: "order_number" },
    });
  });
});
