import type { DataSource } from "./data-source.ts";
import { mapSourceQueries } from "./source-queries.ts";
import type { Filter, QueryState } from "./query-state.ts";

export interface QueryScope {
  filters?: Filter[];
}

type Merge<T> = (value: T) => T;

// The row test reads only the filters, so one constant query asks whether a row is inside the scope.
const UNFILTERED: QueryState = {
  filters: [],
  combine: "and",
  search: null,
  sort: [],
  group: [],
  cursor: null,
};

function remember<T>(merge: Merge<T>): Merge<T> {
  let seen: T | null = null;
  let merged: T | null = null;
  return (value) => {
    if (seen !== value || merged === null) {
      seen = value;
      merged = merge(value);
    }
    return merged;
  };
}

function listScoped(scope: QueryScope): string[] {
  return [...new Set((scope.filters ?? []).map((filter) => filter.field))];
}

export function isScopeEmpty(scope: QueryScope): boolean {
  return (scope.filters ?? []).length === 0;
}

// The merged filters keep their identity while the user's do, so a source that caches by filter identity still hits.
function createScoper(scope: QueryScope): Merge<QueryState> {
  const filters = remember<Filter[]>((own) => [
    ...(scope.filters ?? []),
    ...own,
  ]);
  return (query) => ({
    ...query,
    filters: filters(query.filters),
    combine: "and",
  });
}

export function applyScope(query: QueryState, scope: QueryScope): QueryState {
  return createScoper(scope)(query);
}

// A scope is ANDed with whatever the user picks, so Match any is withdrawn: it would OR the scope away.
export function withScope(source: DataSource, scope: QueryScope): DataSource {
  if (isScopeEmpty(scope)) {
    return source;
  }
  const scoped = listScoped(scope);
  // A check sees only the user's query: the scope may filter a field the grid does not offer as a filter.
  const mapped = mapSourceQueries(source, {
    fetch: createScoper(scope),
    check: (query) => query,
  });
  const { capabilities } = mapped;
  const isOwn = (query: QueryState) =>
    query.combine !== "or" &&
    query.filters.every((filter) => !scoped.includes(filter.field));
  return {
    ...mapped,
    fetchRow: async (key, signal) => {
      const row = await mapped.fetchRow(key, signal);
      return row && mapped.matchesRow(UNFILTERED, row) ? row : null;
    },
    capabilities: {
      ...capabilities,
      combineOr: false,
      filterOps: Object.fromEntries(
        Object.entries(capabilities.filterOps).filter(
          ([key]) => !scoped.includes(key),
        ),
      ),
      groupFields: capabilities.groupFields.filter(
        (key) => !scoped.includes(key),
      ),
      allows: (query) => isOwn(query) && capabilities.allows(query),
    },
  };
}
