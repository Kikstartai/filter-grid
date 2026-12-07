import { describe, expect, test } from "bun:test";

import {
  defaultQuery,
  flipDirection,
  isTargetAvailable,
  listAvailability,
  planHeaderSortPress,
  planSortPress,
} from "./query-actions.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";

describe("a header label press", () => {
  const home = [{ field: "created_at", direction: "desc" as const }];

  test("cycles a column ascending, descending, then back to the default sort", () => {
    const first = planHeaderSortPress(TEST_DEF, home, "total");
    expect(first).toEqual({
      type: "setSort",
      field: "total",
      direction: "asc",
    });
    const asc = [{ field: "total", direction: "asc" as const }];
    expect(planHeaderSortPress(TEST_DEF, asc, "total")).toEqual({
      type: "setSort",
      field: "total",
      direction: "desc",
    });
    const desc = [{ field: "total", direction: "desc" as const }];
    expect(planHeaderSortPress(TEST_DEF, desc, "total")).toEqual({
      type: "resetSort",
    });
  });

  test("the default sort's column only turns", () => {
    expect(planHeaderSortPress(TEST_DEF, home, "created_at")).toEqual({
      type: "setSort",
      field: "created_at",
      direction: "asc",
    });
    const asc = [{ field: "created_at", direction: "asc" as const }];
    expect(planHeaderSortPress(TEST_DEF, asc, "created_at")).toEqual({
      type: "setSort",
      field: "created_at",
      direction: "desc",
    });
    const away = [{ field: "total", direction: "asc" as const }];
    expect(planHeaderSortPress(TEST_DEF, away, "created_at")).toEqual({
      type: "setSort",
      field: "created_at",
      direction: "desc",
    });
  });

  test("turning the first of several sorts keeps the further ones, and a further column starts a sort of its own", () => {
    const several = [
      { field: "total", direction: "asc" as const },
      { field: "name", direction: "asc" as const },
    ];
    expect(planHeaderSortPress(TEST_DEF, several, "total")).toEqual({
      type: "addSort",
      field: "total",
      direction: "desc",
    });
    expect(planHeaderSortPress(TEST_DEF, several, "name")).toEqual({
      type: "setSort",
      field: "name",
      direction: "asc",
    });
  });
});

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

  test("turning a direction goes descending first", () => {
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
