import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import type { AvailabilityContext } from "./capabilities.ts";
import { TEXT_INDEX_MIN_LENGTH } from "./indexes.ts";
import {
  getOperatorShape,
  listFieldOps,
  listFixedValues,
  resolveFieldKind,
} from "./operators.ts";
import {
  applyAction,
  createProbeFilter,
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

const CONTEXT: AvailabilityContext = {
  capabilities: WIDE_CAPABILITIES,
  allSearchMatchesLoaded: true,
};

describe("a probe filter", () => {
  test("for every field and operator it takes, a probe is that operator on that field in its shape", () => {
    for (const field of WIDE_DEF.fields) {
      for (const op of listFieldOps(field)) {
        for (const short of [false, true]) {
          const probe = createProbeFilter(field, op, short);
          expect(probe.field).toBe(field.key);
          expect(probe.op).toBe(op);
          const shape = getOperatorShape(op);
          if (shape === "one" && "value" in probe) {
            const long = resolveFieldKind(field) === "text" && !short;
            expect(probe.value.length).toBe(long ? TEXT_INDEX_MIN_LENGTH : 1);
          }
          if (shape === "list" && "values" in probe) {
            expect(probe.values).toEqual([
              (listFixedValues(field) ?? ["x"])[0],
            ]);
          }
          if (shape === "pair") {
            expect(probe).toMatchObject({ min: "x", max: "y" });
          }
        }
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
