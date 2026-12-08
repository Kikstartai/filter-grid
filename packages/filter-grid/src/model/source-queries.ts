import type { DataSource } from "./data-source.ts";
import type { QueryState } from "./query-state.ts";

export interface QueryMapping {
  fetch: (query: QueryState) => QueryState;
  check: (query: QueryState) => QueryState;
}

// Every member that takes a query is listed here once, so a wrapper that rewrites queries cannot miss one.
export function mapSourceQueries(
  source: DataSource,
  { fetch, check }: QueryMapping,
): DataSource {
  const { capabilities } = source;
  // The row test is cached per query, so the rewritten query must be the same object each time a row is tested.
  const matched = new WeakMap<QueryState, QueryState>();
  return {
    ...source,
    capabilities: {
      ...capabilities,
      allows: (query) => capabilities.allows(check(query)),
    },
    fetchPage: (query, limit, signal) =>
      source.fetchPage(fetch(query), limit, signal),
    fetchCount: (query, signal) => source.fetchCount(fetch(query), signal),
    fetchLaneCounts: (query, lanes, signal) =>
      source.fetchLaneCounts(fetch(query), lanes, signal),
    fetchLaneRows: (query, lanes, limit, signal) =>
      source.fetchLaneRows(fetch(query), lanes, limit, signal),
    fetchTotals: (query, signal) => source.fetchTotals(fetch(query), signal),
    fetchFacets: (query, fields, signal) =>
      source.fetchFacets(fetch(query), fields, signal),
    fetchGroups: (query, signal) => source.fetchGroups(fetch(query), signal),
    fetchExport: (query, request, signal) =>
      source.fetchExport(fetch(query), request, signal),
    matchesRow: (query, row) => {
      const fetched = matched.get(query) ?? fetch(query);
      matched.set(query, fetched);
      return source.matchesRow(fetched, row);
    },
  };
}
