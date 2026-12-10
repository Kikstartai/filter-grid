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
    rows: (query, limit, signal) => source.rows(fetch(query), limit, signal),
    count: (query, signal) => source.count(fetch(query), signal),
    laneCounts: (query, lanes, signal) =>
      source.laneCounts(fetch(query), lanes, signal),
    laneRows: (query, lanes, limit, signal) =>
      source.laneRows(fetch(query), lanes, limit, signal),
    totals: (query, signal) => source.totals(fetch(query), signal),
    groups: (query, signal) => source.groups(fetch(query), signal),
    export: (query, request, signal) =>
      source.export(fetch(query), request, signal),
    matchesRow: (query, row) => {
      const fetched = matched.get(query) ?? fetch(query);
      matched.set(query, fetched);
      return source.matchesRow(fetched, row);
    },
  };
}
