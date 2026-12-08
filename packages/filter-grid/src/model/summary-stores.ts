import type { DataSource, TotalResult } from "./data-source.ts";
import {
  createQueryResource,
  type QueryResource,
  type ResourceGate,
  type ResourceState,
} from "./query-resource.ts";
import type { QueryState } from "./query-state.ts";
import type { QueryStore } from "./query-store.ts";

export type CountState = ResourceState<number | null>;
export type TotalState = ResourceState<TotalResult[]>;

export type CountStore = QueryResource<number | null>;

export type TotalStore = QueryResource<TotalResult[]>;

// A feature whose function the application left out asks for nothing.
function createFeatureResource<R>(
  store: QueryStore,
  supplied: boolean,
  fetch: (query: QueryState, signal: AbortSignal) => Promise<R>,
  empty: R,
  after?: ResourceGate,
): QueryResource<R> {
  return createQueryResource<R>(
    store,
    async (query, signal) => (supplied ? fetch(query, signal) : empty),
    { initial: empty, after },
  );
}

export function createCountStore(
  store: QueryStore,
  source: DataSource,
  after?: ResourceGate,
): CountStore {
  return createFeatureResource<number | null>(
    store,
    source.features.count,
    source.fetchCount,
    null,
    after,
  );
}

export function createTotalStore(
  store: QueryStore,
  source: DataSource,
  after?: ResourceGate,
): TotalStore {
  return createFeatureResource(
    store,
    source.features.totals,
    source.fetchTotals,
    [],
    after,
  );
}

export interface SummaryStores {
  count: CountStore;
  total: TotalStore;
}

export function reloadSummaries({ count, total }: SummaryStores): void {
  count.reload();
  total.reload();
}
