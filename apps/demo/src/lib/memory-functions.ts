import type { DataSource, GridFunctions } from "@kikstart/filter-grid";

// The demo's editing grid answers from rows it keeps in the browser, as another person's server would, so a page can change a row behind the grid's back.
export function toGridFunctions(source: DataSource): GridFunctions {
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
