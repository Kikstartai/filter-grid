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
    listRows: (query, limit, signal, includes) =>
      source.listRows(fetch(query), limit, signal, includes),
    getSummary: (query, includes, signal) =>
      source.getSummary(fetch(query), includes, signal),
    listGroups: (query, signal) => source.listGroups(fetch(query), signal),
    getLanes: (query, lanes, limit, includes, signal) =>
      source.getLanes(fetch(query), lanes, limit, includes, signal),
    export: (query, request, signal) =>
      source.export(fetch(query), request, signal),
    matchesRow: (query, row) => {
      const fetched = matched.get(query) ?? fetch(query);
      matched.set(query, fetched);
      return source.matchesRow(fetched, row);
    },
  };
}
