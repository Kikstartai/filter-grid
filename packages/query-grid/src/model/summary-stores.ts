import type {
  CountResult,
  DataSource,
  FacetCount,
  TotalResult,
} from "./data-source.ts";
import type { QueryState } from "./query-state.ts";
import type {
  NarrowedResult,
  NarrowedState,
  DataSourceCapabilities,
} from "./capabilities.ts";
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
    requestExact: () =>
      resource.refine((query, signal) =>
        source.fetchCount(query, true, signal),
      ),
  };
}

export function createTotalStore(
  store: QueryStore,
  source: DataSource,
): TotalStore {
  return createQueryResource<TotalResult[]>(
    store,
    (query, signal) => source.fetchTotals(query, signal),
    { initial: [] },
  );
}

export function createFacetStore(
  store: QueryStore,
  source: DataSource,
): FacetStore {
  return createQueryResource<FacetCount[]>(
    store,
    (query, signal) => source.fetchFacets(query, signal),
    {
      initial: [],
      keepResult: true,
    },
  );
}

export interface NarrowedSync {
  start: () => () => void;
}

function toNarrowedState(
  capabilities: DataSourceCapabilities,
  query: QueryState,
  result: NarrowedResult,
): NarrowedState {
  return {
    ...result,
    andBasis: capabilities.narrowBasis({ ...query, combine: "and" }),
    orBasis: capabilities.narrowBasis({ ...query, combine: "or" }),
  };
}

export function createNarrowedSync(
  store: QueryStore,
  source: DataSource,
): NarrowedSync {
  const resource = createQueryResource<NarrowedResult | null>(
    store,
    (query, signal) => source.fetchNarrowed(query, signal),
    { initial: null, keepResult: true },
  );
  const publish = () => {
    const { query, result, status, loaded } = resource.getState();
    if (status === "idle" && loaded && result) {
      store.setNarrowed(toNarrowedState(source.capabilities, query, result));
    }
  };
  return { start: () => resource.subscribe(publish) };
}
