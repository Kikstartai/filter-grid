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
import { listFacetFields, type BaseFieldDef } from "./grid-def.ts";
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

// The rows a facet's buckets hold together: a list field's row sits in one bucket per value it holds, so its buckets add up to no row count.
export function sumFacetCounts(
  field: BaseFieldDef,
  counts: FacetCount[],
): number | null {
  if (field.type === "array") {
    return null;
  }
  return counts
    .filter((item) => item.field === field.key)
    .reduce((sum, item) => sum + item.count, 0);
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
  return {
    getState: resource.getState,
    subscribe: resource.subscribe,
    reload: resource.reload,
    watch: (field) => {
      const known = watched.get(field) ?? 0;
      watched.set(field, known + 1);
      if (known === 0) {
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
