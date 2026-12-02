import type {
  CountResult,
  DataSource,
  FacetCount,
  TotalResult,
} from "./data-source.ts";
import { listTotalFields } from "./grid-def.ts";
import {
  createQueryResource,
  type QueryResource,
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

export function createCountStore(
  store: QueryStore,
  source: DataSource,
): CountStore {
  const resource = createQueryResource<CountResult | null>(
    store,
    (query, signal) => source.fetchCount(query, false, signal),
    { initial: null },
  );
  return {
    getState: resource.getState,
    subscribe: resource.subscribe,
    reload: resource.reload,
    requestExact: () => {
      if (source.capabilities.allowsAllOperations) {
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
): TotalStore {
  const unindexed = listTotalFields(store.def).map(
    (field): TotalResult => ({
      field: field.key,
      available: false,
      code: "totals_unindexed",
      params: {},
    }),
  );
  return createQueryResource<TotalResult[]>(
    store,
    async (query, signal) =>
      source.capabilities.allowsAllOperations
        ? source.fetchTotals(query, signal)
        : unindexed,
    { initial: [] },
  );
}

export function createFacetStore(
  store: QueryStore,
  source: DataSource,
): FacetStore {
  return createQueryResource<FacetCount[]>(
    store,
    async (query, signal) =>
      source.capabilities.allowsAllOperations
        ? source.fetchFacets(query, signal)
        : [],
    {
      initial: [],
      keepResult: true,
    },
  );
}
