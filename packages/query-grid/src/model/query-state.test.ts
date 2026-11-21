import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { getOperatorShape } from "./operators.ts";
import { defaultQuery } from "./query-actions.ts";
import {
  getFieldFilter,
  isListFilter,
  listFieldFilters,
  listFilteredFields,
  listThenBy,
} from "./query-state.ts";
import {
  arbitraryFilter,
  arbitraryQuery,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_DEF,
} from "./query.fixture.ts";

const arbitraryKey = fc.constantFrom(
  ...WIDE_DEF.fields.map((field) => field.key),
  "missing",
);

describe("query state properties", () => {
  test(
    "a field's filters are the query's filters on it, in order, and its filter is the first of them",
    () => {
      fc.assert(
        fc.property(arbitraryQuery, arbitraryKey, (query, key) => {
          const own = listFieldFilters(query, key);
          expect(own.every((filter) => filter.field === key)).toBe(true);
          expect(own).toEqual(
            query.filters.filter((filter) => filter.field === key),
          );
          expect(getFieldFilter(query, key)).toBe(own[0] ?? null);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "the filtered fields name each filtered field once, in the order it first appears",
    () => {
      fc.assert(
        fc.property(arbitraryQuery, (query) => {
          const fields = listFilteredFields(query);
          expect(new Set(fields).size).toBe(fields.length);
          expect(fields).toEqual(
            query.filters
              .map((filter) => filter.field)
              .filter((field, at, all) => all.indexOf(field) === at),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a list filter is exactly one that carries values",
    () => {
      fc.assert(
        fc.property(arbitraryFilter, (filter) => {
          expect(isListFilter(filter)).toBe("values" in filter);
          expect(isListFilter(filter)).toBe(
            getOperatorShape(filter.op) === "list",
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("the further sorts of a query", () => {
  test("are none when the query has none", () => {
    expect(listThenBy(defaultQuery(WIDE_DEF))).toEqual([]);
  });
});
