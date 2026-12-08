import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import type { DataSourceCapabilities } from "./capabilities.ts";
import {
  getFilterValueType,
  listFieldOps,
  listFixedValues,
} from "./operators.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { withRequiredFilters } from "./grid-filters.ts";
import {
  applyAction,
  hasClearableFilters,
  createProbeFilter,
  defaultQuery,
  listControlActions,
} from "./query-actions.ts";
import { listFieldFilters, type QueryState } from "./query-state.ts";
import {
  arbitraryQuery,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_CAPABILITIES,
  WIDE_DEF,
} from "./query.fixture.ts";
import { createQueryStore, normalizeQuery } from "./query-store.ts";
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
        const probe = createProbeFilter(WIDE_DEF, field, op);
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

describe("clearFilters", () => {
  const def = {
    ...TEST_DEF,
    filters: [
      "name",
      "region",
      { field: "status", required: true, initialValues: ["open"] },
    ],
  };
  const capabilities = listGridCapabilities(def);
  const busy: QueryState = {
    ...defaultQuery(def),
    filters: [
      { field: "name", op: "contains", value: "ab" },
      { field: "status", op: "in", values: ["done"] },
    ],
    combine: "or",
    search: "abc",
    sort: [{ field: "total", direction: "asc" }],
    group: ["region"],
  };

  test("clears the filters and Match any, and leaves the search, sort and grouping", () => {
    const next = applyAction(def, busy, { type: "clearFilters" }, capabilities);
    expect(next.filters).toEqual([]);
    expect(next.combine).toBe("and");
    expect(next.search).toBe("abc");
    expect(next.sort).toEqual(busy.sort);
    expect(next.group).toEqual(["region"]);
  });

  test("a store with a required filter gets its initial values back in the same change", () => {
    const store = createQueryStore(
      def,
      capabilities,
      busy,
      "table",
      false,
      (query) => withRequiredFilters(def, query, capabilities),
    );
    store.dispatch({ type: "clearFilters" });
    expect(store.getQuery().filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
    ]);
    expect(store.getQuery().sort).toEqual(busy.sort);
    expect(store.getHistoryWrite()).toBe("push");
  });

  test("where the sort is refused without a filter, Clear all falls back to the default sort as removing the filter does", () => {
    const strict = {
      ...capabilities,
      allows: (query: QueryState) =>
        capabilities.allows(query) &&
        (query.filters.length > 0 || query.sort[0]?.field !== "total"),
    };
    const next = applyAction(def, busy, { type: "clearFilters" }, strict);
    expect(next.filters).toEqual([]);
    expect(next.sort).toEqual(def.defaultSort);
    expect(next.search).toBe("abc");
  });
});

describe("hasClearableFilters", () => {
  const def = {
    ...TEST_DEF,
    filters: [
      "name",
      { field: "status", required: true, initialValues: ["open"] },
    ],
  };
  const capabilities = listGridCapabilities(def);
  const seeded = withRequiredFilters(def, defaultQuery(def), capabilities);

  test("a required filter on its initial values leaves nothing to clear", () => {
    expect(hasClearableFilters(def, seeded, capabilities)).toBe(false);
  });

  test("another filter, a required filter moved off its initial values, or Match any can be cleared", () => {
    expect(
      hasClearableFilters(
        def,
        {
          ...seeded,
          filters: [
            ...seeded.filters,
            { field: "name", op: "contains", value: "ab" },
          ],
        },
        capabilities,
      ),
    ).toBe(true);
    expect(
      hasClearableFilters(
        def,
        {
          ...seeded,
          filters: [{ field: "status", op: "in", values: ["done"] }],
        },
        capabilities,
      ),
    ).toBe(true);
    expect(
      hasClearableFilters(def, { ...seeded, combine: "or" }, capabilities),
    ).toBe(true);
  });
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
