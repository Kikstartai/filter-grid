import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import type { DataSourceCapabilities } from "./capabilities.ts";
import {
  getFilterValueType,
  listFieldOps,
  listFixedValues,
} from "./operators.ts";
import {
  applyAction,
  createProbeFilter,
  defaultQuery,
  listControlActions,
} from "./query-actions.ts";
import { listFieldFilters } from "./query-state.ts";
import {
  arbitraryQuery,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_CAPABILITIES,
  WIDE_DEF,
} from "./query.fixture.ts";
import { normalizeQuery } from "./query-store.ts";
import { toLiteralQuery } from "./literal-filters.ts";
import {
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  validateQueryValues,
} from "./query-validate.ts";

const CONTEXT: DataSourceCapabilities = WIDE_CAPABILITIES;

describe("a probe filter", () => {
  test("for every field and operator it takes, a probe is that operator on that field in its shape", () => {
    for (const field of WIDE_DEF.fields) {
      for (const op of listFieldOps(field)) {
        const probe = createProbeFilter(field, op);
        expect(probe.field).toBe(field.key);
        expect(probe.op).toBe(op);
        const shape = getFilterValueType(op);
        const fixed = listFixedValues(field);
        if (shape === "list" && "values" in probe && fixed) {
          expect(probe.values).toEqual([fixed[0]]);
        }
        const query = { ...defaultQuery(WIDE_DEF), filters: [probe] };
        expect(
          validateQueryValues(WIDE_DEF, toLiteralQuery(WIDE_DEF, query, null)),
        ).toBeNull();
      }
    }
  });
});

describe("control action properties", () => {
  test(
    "the actions start with reset, remove each filter where it stands, and undo what the query has",
    () => {
      fc.assert(
        fc.property(arbitraryQuery, (query) => {
          const actions = listControlActions(WIDE_DEF, query, CONTEXT);
          expect(actions[0]).toEqual({ type: "reset" });
          const removals = actions.filter(
            (action) => action.type === "removeFilter",
          );
          expect(removals).toEqual(
            query.filters.map((filter) => ({
              type: "removeFilter",
              field: filter.field,
              at: listFieldFilters(query, filter.field).indexOf(filter),
            })),
          );
          const has = (match: object) =>
            actions.some((action) => Bun.deepEquals(action, match));
          expect(has({ type: "clearSearch" })).toBe(query.search !== null);
          expect(has({ type: "setGroup", field: null })).toBe(
            query.group.length > 0,
          );
          if (query.combine === "or") {
            expect(has({ type: "setCombine", combine: "and" })).toBe(true);
          }
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "every control action applies without throwing",
    () => {
      fc.assert(
        fc.property(arbitraryQuery, (query) => {
          for (const action of listControlActions(WIDE_DEF, query, CONTEXT)) {
            applyAction(WIDE_DEF, query, action, CONTEXT);
          }
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("an action the URL would reset", () => {
  test("a search outside its length never lands, so a reload keeps the query", () => {
    const query = defaultQuery(WIDE_DEF);
    for (const value of [
      "x".repeat(SEARCH_MIN_LENGTH - 1),
      "x".repeat(SEARCH_MAX_LENGTH + 1),
    ]) {
      const next = applyAction(
        WIDE_DEF,
        query,
        { type: "setSearch", value },
        CONTEXT,
      );
      expect(next).toBe(query);
    }
    const landed = applyAction(
      WIDE_DEF,
      query,
      { type: "setSearch", value: "x".repeat(SEARCH_MIN_LENGTH) },
      CONTEXT,
    );
    expect(normalizeQuery(WIDE_DEF, CONTEXT, landed)).toBe(landed);
    expect(landed.search).toBe("x".repeat(SEARCH_MIN_LENGTH));
  });
});
