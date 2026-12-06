import { describe, expect, test } from "bun:test";

import {
  CONFORMANCE_DEF,
  CONFORMANCE_ROWS,
  toConformanceQuery,
} from "./conformance.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { normalizeQuery } from "./query-store.ts";
import { isScopeEmpty, withScope } from "./scope.ts";

const SIGNAL = new AbortController().signal;

describe("an empty scope", () => {
  test("has no filters", () => {
    expect(isScopeEmpty({})).toBe(true);
    expect(isScopeEmpty({ filters: [] })).toBe(true);
    expect(isScopeEmpty({ filters: [{ field: "status", op: "blank" }] })).toBe(
      false,
    );
  });
});

describe("a scope on a field the def does not offer as a filter", () => {
  const source = withScope(
    createMemoryDataSource(CONFORMANCE_DEF, CONFORMANCE_ROWS),
    { filters: [{ field: "weight", op: "gt", value: "0.15" }] },
  );

  test("is ANDed into every read after the user's query is held to the def's filters", async () => {
    const own = toConformanceQuery(CONFORMANCE_DEF, {
      filters: [{ field: "status", op: "in", values: ["paid"] }],
    });
    const page = await source.fetchPage(own, 20, SIGNAL);
    const count = await source.fetchCount(own, true, SIGNAL);
    expect(page.rows.map((row) => row.id)).toEqual([2, 10]);
    expect(count.count).toBe(2);
  });

  test("is never a filter the user may pick", () => {
    const picked = toConformanceQuery(CONFORMANCE_DEF, {
      filters: [{ field: "weight", op: "gt", value: "1" }],
    });
    expect(source.capabilities.allows(picked)).toBe(false);
    expect(
      normalizeQuery(CONFORMANCE_DEF, source.capabilities, picked).filters,
    ).toEqual([]);
  });
});
