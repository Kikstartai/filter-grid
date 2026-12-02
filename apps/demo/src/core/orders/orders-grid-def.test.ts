import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";

import {
  decodeQuery,
  defaultQuery,
  isOpIndexed,
  isQueryRunnable,
  listAvailability,
  listGridIndexes,
  listSortIndexes,
  normalizeQuery,
  OPERATORS,
  toLiteralQuery,
  type IndexDef,
} from "@kikstart/filter-grid";
import { createHttpSource } from "@kikstart/filter-grid/http";
import { validateGridDef } from "@kikstart/filter-grid-postgres";

import { ORDERS_API, ORDERS_GRID_DEF } from "./orders-grid-def";

const CAPABILITIES = createHttpSource(ORDERS_GRID_DEF, ORDERS_API).capabilities;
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

describe("orders grid def", () => {
  test("the def is valid, plain data and allows only what its indexes answer", () => {
    expect(validateGridDef(ORDERS_GRID_DEF)).toEqual([]);
    expect(JSON.parse(JSON.stringify(ORDERS_GRID_DEF))).toEqual(
      ORDERS_GRID_DEF,
    );
    expect(CAPABILITIES.enforcesIndexes).toBe(true);
  });

  test("every declared index, the manual order's included, is built by the plain migration", () => {
    for (const index of listGridIndexes(ORDERS_GRID_DEF)) {
      expect([index, MIGRATION.includes(toIndexSql(index))]).toEqual([
        index,
        true,
      ]);
    }
  });

  test("an operator is available on a field exactly when an index the operator table names answers that indexed field", () => {
    const availability = listAvailability(ORDERS_GRID_DEF, BASE, CAPABILITIES);
    for (const [key, entries] of Object.entries(availability.filters)) {
      for (const entry of entries) {
        const literal = entry.op === "in_period" || entry.op === "none_of";
        if (literal) {
          continue;
        }
        expect([key, entry.op, entry.available]).toEqual([
          key,
          entry.op,
          isOpIndexed(ORDERS_GRID_DEF, key, entry.op),
        ]);
        if (OPERATORS[entry.op].indexTypes === null) {
          expect(entry.reason?.code).toBe("filter_unindexed");
        }
      }
    }
    expect(availability.combineOr).toBe(false);
    expect(availability.search).toBe(false);
    expect(availability.groups).toEqual([]);
    expect(availability.exactCount).toBe(false);
  });

  test("the sorts are the columns a sort index leads, and then-by follows a declared order", () => {
    const leads = new Set(
      listSortIndexes(listGridIndexes(ORDERS_GRID_DEF)).map(
        (index) => index.sort[0],
      ),
    );
    const availability = listAvailability(ORDERS_GRID_DEF, BASE, CAPABILITIES);
    expect(new Set(availability.sorts)).toEqual(leads);
    const byItems = {
      ...BASE,
      sort: [{ field: "item_count", direction: "desc" as const }],
    };
    expect(
      listAvailability(ORDERS_GRID_DEF, byItems, CAPABILITIES).thenBy,
    ).toEqual(["total"]);
  });

  test("a URL the indexes do not answer falls back to the default query", () => {
    const negated = decodeQuery(
      ORDERS_GRID_DEF,
      new URLSearchParams("f.status_code.none_of=paid&f.region.not_equals=x"),
    );
    expect(isQueryRunnable(ORDERS_GRID_DEF, negated)).toBe(false);
    expect(normalizeQuery(ORDERS_GRID_DEF, CAPABILITIES, negated)).toEqual(
      BASE,
    );
    const indexed = decodeQuery(
      ORDERS_GRID_DEF,
      new URLSearchParams(
        "f.status_code.any_of=paid&f.customer_name.contains=smi&sort=total.asc",
      ),
    );
    expect(
      isQueryRunnable(
        ORDERS_GRID_DEF,
        toLiteralQuery(ORDERS_GRID_DEF, indexed, null),
      ),
    ).toBe(true);
  });
});
