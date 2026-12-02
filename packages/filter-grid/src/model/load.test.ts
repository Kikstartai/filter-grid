import { describe, expect, test } from "bun:test";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { isAbort, sameFilters } from "./load.ts";
import { defaultQuery } from "./query-actions.ts";

const BASE = defaultQuery(TEST_DEF);

describe("an abort", () => {
  test("is anything named AbortError, the application's own error included, and nothing else", () => {
    expect(isAbort(new DOMException("stop", "AbortError"))).toBe(true);
    expect(isAbort(new DOMException("stop", "TimeoutError"))).toBe(false);
    expect(isAbort(new Error("AbortError"))).toBe(false);
    expect(
      isAbort(Object.assign(new Error("stop"), { name: "AbortError" })),
    ).toBe(true);
    expect(isAbort("AbortError")).toBe(false);
  });
});

describe("the same filters", () => {
  test("means the same filter list, combinator and search, whatever the sort or page", () => {
    const moved = { ...BASE, cursor: "x", group: ["status"] };
    expect(sameFilters(BASE, moved)).toBe(true);
    expect(sameFilters(BASE, { ...BASE, filters: [] })).toBe(false);
    expect(sameFilters(BASE, { ...BASE, combine: "or" })).toBe(false);
    expect(sameFilters(BASE, { ...BASE, search: "acme" })).toBe(false);
  });
});
