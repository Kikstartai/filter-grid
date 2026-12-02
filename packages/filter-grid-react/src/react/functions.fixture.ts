import type { DataSource, GridFunctions } from "@kikstart/filter-grid";

// A test reaches into a source's reads with spies; the provider takes functions, so the spies are handed over as one.
export function toFunctions(source: DataSource): GridFunctions {
  return {
    rows: (query, signal) => source.fetchPage(query, query.limit, signal),
    count: (query, signal) => source.fetchCount(query, query.exact, signal),
    totals: (query, signal) => source.fetchTotals(query, signal),
    facets: (query, signal) => source.fetchFacets(query, signal),
    options: (field, search, signal) =>
      source.fetchOptions(field, search, signal),
    groups: (query, signal) => source.fetchGroups(query, signal),
    export: (query, signal) =>
      source.fetchExport(
        query,
        { columns: query.columns ?? undefined },
        signal,
      ),
    saveEdits: (edits) => source.saveEdits(edits),
    changeLane: (id, to) => source.changeLane(id, to),
    reorderRow: (move) => source.reorderRow(move),
    transitions: (signal) => source.fetchTransitions(signal),
  };
}
