import type {
  CountResult,
  DataSource,
  FacetCount,
  TotalResult,
} from "./data-source.ts";
import {
  createQueryResource,
  type QueryResource,
  type ResourceGate,
  type ResourceState,
} from "./query-resource.ts";
import type { QueryStore } from "./query-store.ts";

export type CountState = ResourceState<CountResult | null>;
export type TotalState = ResourceState<TotalResult[]>;
export type FacetState = ResourceState<FacetCount[]>;

type ResourceStore<R> = Pick<
  QueryResource<R>,
  "getState" | "subscribe" | "reload"
>;

export interface CountStore extends ResourceStore<CountResult | null> {
  requestExact: () => void;
}

export type TotalStore = ResourceStore<TotalResult[]>;
export type FacetStore = ResourceStore<FacetCount[]>;

// A feature whose function the application left out asks for nothing.
export function createCountStore(
  store: QueryStore,
  source: DataSource,
  after?: ResourceGate,
): CountStore {
  const supplied = source.features.count;
  const resource = createQueryResource<CountResult | null>(
    store,
    async (query, signal) =>
      supplied ? source.fetchCount(query, false, signal) : null,
    { initial: null, after },
  );
  return {
    getState: resource.getState,
    subscribe: resource.subscribe,
    reload: resource.reload,
    requestExact: () => {
      if (supplied) {
        resource.refine((query, signal) =>
          source.fetchCount(query, true, signal),
        );
      }
    },
  };
}

export function createTotalStore(
  store: QueryStore,
  source: DataSource,
  after?: ResourceGate,
): TotalStore {
  const supplied = source.features.totals;
  return createQueryResource<TotalResult[]>(
    store,
    async (query, signal) =>
      supplied ? source.fetchTotals(query, signal) : [],
    { initial: [], after },
  );
}

export function createFacetStore(
  store: QueryStore,
  source: DataSource,
  after?: ResourceGate,
): FacetStore {
  const supplied = source.features.facets;
  return createQueryResource<FacetCount[]>(
    store,
    async (query, signal) =>
      supplied ? source.fetchFacets(query, signal) : [],
    { initial: [], keepResult: true, after },
  );
}
