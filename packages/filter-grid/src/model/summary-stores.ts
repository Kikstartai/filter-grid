import type { DataSource, FacetCount, TotalResult } from "./data-source.ts";
import {
  createQueryResource,
  type QueryResource,
  type ResourceGate,
  type ResourceState,
} from "./query-resource.ts";
import { listCountedFacetFields } from "./grid-def.ts";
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

export function sumFacetCounts(counts: FacetCount[]): number {
  return counts.reduce((sum, item) => sum + item.count, 0);
}

// Only the fields a mounted panel shows are counted, so a page with no facet panel asks for no facets.
export function createFacetStore(
  store: QueryStore,
  source: DataSource,
  after?: ResourceGate,
): FacetStore {
  const supplied = source.features.facets;
  const watched = new Map<string, number>();
  const countedFields = new Set(
    listCountedFacetFields(store.def).map((field) => field.key),
  );
  const resource = createQueryResource<FacetCount[]>(
    store,
    async (query, signal) => {
      const fields = [...countedFields].filter((key) => watched.has(key));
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
      if (known === 0 && countedFields.has(field)) {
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

export interface SummaryStores {
  count: CountStore;
  total: TotalStore;
  facet: FacetStore;
}

export function reloadSummaries({ count, total, facet }: SummaryStores): void {
  count.reload();
  total.reload();
  facet.reload();
}
