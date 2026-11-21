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
  test("every fetch sees the fetch mapping, every check the check one, and the basis its own", async () => {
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
      isNarrowed: (query: QueryState) => {
        record("isNarrowed")(query);
        return false;
      },
      narrowBasis: (query: QueryState) => {
        record("narrowBasis")(query);
        return "";
      },
      isFacetCountExact: (query: QueryState) => {
        record("isFacetCountExact")(query);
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
      fetchNarrowed: fetched("fetchNarrowed"),
      fetchExport: fetched("fetchExport"),
    });
    const mapped = mapSourceQueries(source, {
      fetch: (query) => tag(query, "fetch"),
      check: (query) => tag(query, "check"),
      basis: (query) => tag(query, "basis"),
    });
    mapped.capabilities.canRun(BASE);
    mapped.capabilities.isNarrowed(BASE);
    mapped.capabilities.narrowBasis(BASE);
    mapped.capabilities.isFacetCountExact(BASE, "status");
    await mapped.fetchPage(BASE, 10, signal);
    await mapped.fetchCount(BASE, false, signal);
    await mapped.fetchTotals(BASE, signal);
    await mapped.fetchFacets(BASE, signal);
    await mapped.fetchGroups(BASE, signal);
    await mapped.fetchNarrowed(BASE, signal);
    await mapped.fetchExport(BASE, {}, signal);
    expect(seen).toEqual([
      "canRun:check",
      "isNarrowed:check",
      "narrowBasis:basis",
      "isFacetCountExact:check",
      "fetchPage:fetch",
      "fetchCount:fetch",
      "fetchTotals:fetch",
      "fetchFacets:fetch",
      "fetchGroups:fetch",
      "fetchNarrowed:fetch",
      "fetchExport:fetch",
    ]);
  });

  test("the basis follows the check when no basis is given", () => {
    const seen: (string | null)[] = [];
    const capabilities = {
      ...createMemorySource(TEST_DEF, []).capabilities,
      narrowBasis: (query: QueryState) => {
        seen.push(query.cursor);
        return "";
      },
    };
    const mapped = mapSourceQueries(createTestSource(capabilities), {
      fetch: (query) => tag(query, "fetch"),
      check: (query) => tag(query, "check"),
    });
    mapped.capabilities.narrowBasis(BASE);
    expect(seen).toEqual(["check"]);
  });
});
