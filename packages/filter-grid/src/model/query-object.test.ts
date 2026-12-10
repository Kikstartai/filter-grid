import { describe, expect, test } from "bun:test";

import { buildCursorCondition, type Condition } from "./condition.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { encodeCursor } from "./paging.ts";
import { defaultQuery } from "./query-actions.ts";
import { buildRowsQuery } from "./query-object.ts";

describe("buildRowsQuery", () => {
  test("takes its cursor condition from the builder the source gives it", () => {
    const query = {
      ...defaultQuery(TEST_DEF),
      cursor: encodeCursor([
        "2026-01-02T00:00:00.000Z",
        "6f1c2a52-3b5e-4c43-9a51-8f0d3c7e2b10",
      ]),
    };
    const marker: Condition = { type: "null", field: "id" };
    expect(buildRowsQuery(TEST_DEF, query, 10, () => marker).after).toBe(
      marker,
    );
    expect(
      buildRowsQuery(TEST_DEF, query, 10, buildCursorCondition).after,
    ).toEqual(buildCursorCondition(TEST_DEF, query));
  });
});
