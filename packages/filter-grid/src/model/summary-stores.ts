import type { DataSource, FacetCount, TotalResult } from "./data-source.ts";
import {
  createQueryResource,
  type QueryResource,
  type ResourceGate,
  type ResourceState,
} from "./query-resource.ts";
import { listFacetFields, type BaseFieldDef } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import type { QueryStore } from "./query-store.ts";

export type CountState = ResourceState<number | null>;
export type TotalState = ResourceState<TotalResult[]>;
export type FacetState = ResourceState<FacetCount[]>;

export type CountStore = QueryResource<number | null>;

export type TotalStore = QueryResource<TotalResult[]>;

export interface FacetStore extends QueryResource<FacetCount[]> {
  watch: (field: string) => () => void;
}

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
    ...resource,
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
