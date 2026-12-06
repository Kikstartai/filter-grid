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
import { listFacetFields } from "./grid-def.ts";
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

export interface FacetStore extends ResourceStore<FacetCount[]> {
  watch: (field: string) => () => void;
}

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

// Only the fields a mounted panel shows are counted, so a page with no facet panel asks for no facets.
export function createFacetStore(
  store: QueryStore,
  source: DataSource,
  after?: ResourceGate,
): FacetStore {
  const supplied = source.features.facets;
  const watched = new Map<string, number>();
  const resource = createQueryResource<FacetCount[]>(
    store,
    async (query, signal) => {
      const fields = listFacetFields(store.def)
        .map((field) => field.key)
        .filter((key) => watched.has(key));
      return supplied && fields.length > 0
        ? source.fetchFacets(query, fields, signal)
        : [];
    },
    { initial: [], keepResult: true, after },
  );
  let started = false;
  return {
    getState: resource.getState,
    subscribe: (listener) => {
      started = true;
      return resource.subscribe(listener);
    },
    reload: resource.reload,
    watch: (field) => {
      const known = watched.get(field) ?? 0;
      watched.set(field, known + 1);
      if (known === 0 && started) {
        resource.reload();
      }
      return () => {
        const left = (watched.get(field) ?? 1) - 1;
        if (left > 0) {
          watched.set(field, left);
        } else {
          watched.delete(field);
        }
      };
    },
  };
}
