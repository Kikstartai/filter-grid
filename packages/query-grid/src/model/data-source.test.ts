import { describe, expect, test } from "bun:test";

import { mapSourceQueries, type DataSource } from "./data-source.ts";
import { createTestSource, TEST_DEF } from "./grid-def.fixture.ts";
import { createMemorySource } from "./memory-source.ts";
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
      ...createMemorySource(TEST_DEF, []).capabilities,
      canRun: (query: QueryState) => {
        record("canRun")(query);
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
      fetchFacets: fetched("fetchFacets"),
      fetchGroups: fetched("fetchGroups"),
      fetchExport: fetched("fetchExport"),
    });
    const mapped = mapSourceQueries(source, {
      fetch: (query) => tag(query, "fetch"),
      check: (query) => tag(query, "check"),
    });
    mapped.capabilities.canRun(BASE);
    await mapped.fetchPage(BASE, 10, signal);
    await mapped.fetchCount(BASE, false, signal);
    await mapped.fetchTotals(BASE, signal);
    await mapped.fetchFacets(BASE, signal);
    await mapped.fetchGroups(BASE, signal);
    await mapped.fetchExport(BASE, {}, signal);
    expect(seen).toEqual([
      "canRun:check",
      "fetchPage:fetch",
      "fetchCount:fetch",
      "fetchTotals:fetch",
      "fetchFacets:fetch",
      "fetchGroups:fetch",
      "fetchExport:fetch",
    ]);
  });
});
