import { describe, expect, test } from "bun:test";

import { isScopeEmpty } from "./scope.ts";

describe("an empty scope", () => {
  test("has no filters", () => {
    expect(isScopeEmpty({})).toBe(true);
    expect(isScopeEmpty({ filters: [] })).toBe(true);
    expect(isScopeEmpty({ filters: [{ field: "status", op: "blank" }] })).toBe(
      false,
    );
  });
});
