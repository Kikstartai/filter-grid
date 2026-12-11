import { describe, expect, test } from "bun:test";

import { SAMPLE_DEF, SAMPLE_ROWS, toSampleQuery } from "./sample.fixture.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { applyAction, validateUserQuery } from "./query-actions.ts";
import { normalizeQuery } from "./query-store.ts";
import { FILTER_MAX } from "./query-state.ts";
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
  const source = withScope(createMemoryDataSource(SAMPLE_DEF, SAMPLE_ROWS), {
    filters: [{ field: "weight", op: "gt", value: "0.15" }],
  });

  test("is ANDed into every read after the user's query is held to the def's filters", async () => {
    const own = toSampleQuery(SAMPLE_DEF, {
      filters: [{ field: "status", op: "in", values: ["paid"] }],
    });
    const page = await source.listRows(own, 20, SIGNAL);
    const { count } = await source.getSummary(
      own,
      { includeCount: true },
      SIGNAL,
    );
    expect(page.rows.map((row) => row.id)).toEqual([2, 10]);
    expect(count).toBe(2);
  });

  test("adds its filters past the user's cap, since the cap bounds only what the user picks", async () => {
    const own = toSampleQuery(SAMPLE_DEF, {
      filters: Array.from({ length: FILTER_MAX }, () => ({
        field: "status" as const,
        op: "in" as const,
        values: ["paid"],
      })),
    });
    expect(validateUserQuery(SAMPLE_DEF, source.capabilities, own)).toBeNull();
    const page = await source.listRows(own, 20, SIGNAL);
    expect(page.rows.map((row) => row.id)).toEqual([2, 10]);
    const over = { ...own, filters: [...own.filters, own.filters[0]] };
    expect(validateUserQuery(SAMPLE_DEF, source.capabilities, over)).toEqual({
      code: "too_many_filters",
      params: { max: FILTER_MAX },
    });
    const labels = {
      type: "setFilter" as const,
      filter: { field: "labels", op: "in" as const, values: ["x"] },
    };
    expect(applyAction(SAMPLE_DEF, own, labels, source.capabilities)).toBe(own);
    expect(
      normalizeQuery(SAMPLE_DEF, source.capabilities, over).filters,
    ).toEqual([]);
  });

  test("is never a filter the user may pick", () => {
    const picked = toSampleQuery(SAMPLE_DEF, {
      filters: [{ field: "weight", op: "gt", value: "1" }],
    });
    expect(source.capabilities.allows(picked)).toBe(false);
    expect(
      normalizeQuery(SAMPLE_DEF, source.capabilities, picked).filters,
    ).toEqual([]);
  });
});

describe("one row read through a scope", () => {
  const source = withScope(createMemoryDataSource(SAMPLE_DEF, SAMPLE_ROWS), {
    filters: [{ field: "status", op: "in", values: ["paid"] }],
  });

  test("finds a row the scope holds", async () => {
    expect((await source.getRow("2", SIGNAL))?.id).toBe(2);
  });

  test("answers null for a row outside the scope", async () => {
    expect(await source.getRow("1", SIGNAL)).toBeNull();
  });
});
