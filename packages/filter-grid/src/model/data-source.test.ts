import { describe, expect, test } from "bun:test";

import { createGridSource, type DataSource } from "./data-source.ts";
import { mapSourceQueries } from "./source-queries.ts";
import { isProblem, toProblem } from "./problems.ts";
import { createTestSource, TEST_DEF } from "./grid-def.fixture.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";

const BASE = defaultQuery(TEST_DEF);
const signal = new AbortController().signal;

function tag(query: QueryState, label: string): QueryState {
  return { ...query, cursor: label };
}

describe("mapping a source's queries", () => {
  test("every fetch sees the fetch mapping and the check sees the check one", async () => {
    const seen: string[] = [];
    const record = (name: string) => (query: QueryState) => {
      seen.push(`${name}:${query.cursor}`);
    };
    const capabilities = {
      ...createMemoryDataSource(TEST_DEF, []).capabilities,
      allows: (query: QueryState) => {
        record("allows")(query);
        return true;
      },
    };
    const fetched = (name: string) => async (query: QueryState) => {
      record(name)(query);
      return null as never;
    };
    const source: DataSource = createTestSource(capabilities, {
      fetchPage: fetched("fetchPage"),
      fetchCount: fetched("fetchCount"),
      fetchTotals: fetched("fetchTotals"),
      fetchGroups: fetched("fetchGroups"),
      fetchExport: fetched("fetchExport"),
    });
    const mapped = mapSourceQueries(source, {
      fetch: (query) => tag(query, "fetch"),
      check: (query) => tag(query, "check"),
    });
    mapped.capabilities.allows(BASE);
    await mapped.fetchPage(BASE, 10, signal);
    await mapped.fetchCount(BASE, signal);
    await mapped.fetchTotals(BASE, signal);
    await mapped.fetchGroups(BASE, signal);
    await mapped.fetchExport(BASE, { columns: [], fileName: "x.csv" }, signal);
    expect(seen).toEqual([
      "allows:check",
      "fetchPage:fetch",
      "fetchCount:fetch",
      "fetchTotals:fetch",
      "fetchGroups:fetch",
      "fetchExport:fetch",
    ]);
  });
});

describe("a server grid's functions", () => {
  const rows = [{ id: "a", total: 100 }];

  test("rows answers the query and the page size; a missing function lights nothing up", async () => {
    const seen: QueryState[] = [];
    const source = createGridSource(TEST_DEF, {
      rows: async (query) => {
        seen.push(query);
        return { rows, nextCursor: null };
      },
    });
    expect(await source.fetchPage(BASE, 25, signal)).toEqual({
      rows,
      nextCursor: null,
    });
    expect(seen[0]).toMatchObject({ limit: 25, sort: BASE.sort });
    expect(Object.values(source.features).every((on) => !on)).toBe(true);
    await expect(source.fetchCount(BASE, signal)).rejects.toMatchObject({
      code: "unsupported",
      params: { feature: "count" },
    });
    await expect(source.fetchRow("1", signal)).rejects.toMatchObject({
      code: "unsupported",
      params: { feature: "row" },
    });
  });

  test("a returned problem and a thrown one both reach the caller as a code with params", async () => {
    const source = createGridSource(TEST_DEF, {
      rows: async () => ({
        code: "filter_not_indexed",
        params: { field: "note" },
      }),
      count: async () => {
        throw { code: "query_timeout", params: {} };
      },
      export: async () => ({
        code: "export_too_large",
        params: { limit: 5 },
      }),
    });
    await expect(source.fetchPage(BASE, 10, signal)).rejects.toMatchObject({
      code: "filter_not_indexed",
      params: { field: "note" },
    });
    await expect(
      source.fetchExport(
        BASE,
        { columns: ["total"], fileName: "x.csv" },
        signal,
      ),
    ).rejects.toMatchObject({
      code: "export_too_large",
      params: { limit: 5 },
    });
    const thrown = await source
      .fetchCount(BASE, signal)
      .catch((error: unknown) => toProblem(error));
    expect(thrown).toEqual({ code: "query_timeout", params: {} });
  });

  test("a function sees the literal form of browser-only intent, and the column flags", async () => {
    const queries: QueryState[] = [];
    const source = createGridSource(TEST_DEF, {
      rows: async (query) => {
        queries.push(query);
        return { rows: [], nextCursor: null };
      },
      count: async (query) => {
        queries.push(query);
        return 1;
      },
      export: async (query) => {
        queries.push(query);
      },
    });
    const withPeriod: QueryState = {
      ...BASE,
      filters: [{ field: "created_at", op: "in_period", period: "today" }],
    };
    await source.fetchPage(withPeriod, 10, signal);
    expect(queries[0].filters.map((filter) => filter.op)).toEqual(["between"]);
    expect(await source.fetchCount(BASE, signal)).toBe(1);
    const request = { columns: ["total"], fileName: "rows.csv" };
    await source.fetchExport(BASE, request, signal);
    expect(queries[2]).toMatchObject(request);
    expect(source.features).toMatchObject({ count: true, export: true });
  });
});

describe("a problem", () => {
  test("is exactly a string code beside string or number params", () => {
    expect(isProblem({ code: "x", params: {} })).toBe(true);
    expect(isProblem({ code: "x", params: { field: "a", max: 2 } })).toBe(true);
    expect(
      isProblem({
        error: "e",
        message: "m",
        code: "x",
        params: { field: "a" },
      }),
    ).toBe(true);
    expect(isProblem({ code: "x" })).toBe(false);
    expect(isProblem({ code: "", params: {} })).toBe(false);
    expect(isProblem([{ code: "x", params: {} }])).toBe(false);
    expect(isProblem({ id: "a", code: "x" })).toBe(false);
    expect(toProblem(new Error("boom"))).toEqual({
      code: "request_failed",
      params: {},
    });
  });
});
