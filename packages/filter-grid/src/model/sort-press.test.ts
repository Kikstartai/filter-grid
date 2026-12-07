import { describe, expect, test } from "bun:test";

import {
  defaultQuery,
  flipDirection,
  isTargetAvailable,
  listAvailability,
  planSortPress,
} from "./query-actions.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";

describe("a further sort column", () => {
  const sorts = [{ field: "created_at", direction: "desc" as const }];

  test("is added the way the first runs, then turned, then removed", () => {
    expect(planSortPress(sorts, "name")).toEqual({
      type: "addSort",
      field: "name",
      direction: "desc",
    });
    const added = [...sorts, { field: "name", direction: "desc" as const }];
    expect(planSortPress(added, "name")).toEqual({
      type: "addSort",
      field: "name",
      direction: "asc",
    });
    const turned = [...sorts, { field: "name", direction: "asc" as const }];
    expect(planSortPress(turned, "name")).toEqual({
      type: "removeSort",
      field: "name",
    });
    expect(planSortPress([], "name")).toMatchObject({ direction: "asc" });
  });

  test("a header press turns the direction, descending first", () => {
    expect(flipDirection(null)).toBe("desc");
    expect(flipDirection("desc")).toBe("asc");
    expect(flipDirection("asc")).toBe("desc");
  });
});

describe("a control's availability", () => {
  test("is read off the availability the query has", () => {
    const capabilities = listGridCapabilities(TEST_DEF, true);
    const availability = listAvailability(
      TEST_DEF,
      defaultQuery(TEST_DEF),
      capabilities,
    );
    expect(isTargetAvailable(availability, { type: "search" })).toBe(true);
    expect(
      isTargetAvailable(availability, {
        type: "filter",
        field: "status",
        op: "in",
      }),
    ).toBe(true);
    expect(
      isTargetAvailable(availability, { type: "sort", field: "missing" }),
    ).toBe(false);
  });
});
