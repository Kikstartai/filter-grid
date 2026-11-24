import type {
  DataSourceCapabilities,
  NarrowedResult,
  NarrowedState,
  OfferContext,
} from "./capabilities.ts";
import type { DataSource } from "./data-source.ts";
import { sameJson } from "./load.ts";
import { createQueryResource, type ResourceState } from "./query-resource.ts";
import type { QueryStore } from "./query-store.ts";
import { areAllSearchMatchesLoaded, type RowStore } from "./row-store.ts";
import { createStore, type Listener } from "./store.ts";

export interface OfferStore {
  getState: () => OfferContext;
  subscribe: (listener: Listener) => () => void;
  start: () => () => void;
}

function readNarrowed(
  capabilities: DataSourceCapabilities,
  state: ResourceState<NarrowedResult | null>,
): NarrowedState | null {
  const { query, result, status, loaded } = state;
  if (status !== "idle" || !loaded || !result) {
    return null;
  }
  return {
    ...result,
    andBasis: capabilities.narrowBasis({ ...query, combine: "and" }),
    orBasis: capabilities.narrowBasis({ ...query, combine: "or" }),
  };
}

export function initialOfferContext(
  capabilities: DataSourceCapabilities,
): OfferContext {
  return { capabilities, allSearchMatchesLoaded: false, narrowed: null };
}

export function createOfferStore(
  query: QueryStore,
  rows: RowStore,
  source: DataSource,
): OfferStore {
  const { capabilities } = source;
  const narrowed = capabilities.narrowLimited
    ? createQueryResource<NarrowedResult | null>(
        query,
        (current, signal) => source.fetchNarrowed(current, signal),
        { initial: null, keepResult: true },
      )
    : null;
  const store = createStore(initialOfferContext(capabilities));
  let narrowedSeen: ResourceState<NarrowedResult | null> | null = null;

  // A narrowed size that is still loading keeps the last one, so a held control does not flicker while the new size is counted.
  const derive = () => {
    const current = store.get();
    const allSearchMatchesLoaded = areAllSearchMatchesLoaded(
      capabilities,
      rows.getState(),
    );
    const narrowedState = narrowed?.getState() ?? null;
    const fresh =
      narrowedState && narrowedState !== narrowedSeen
        ? readNarrowed(capabilities, narrowedState)
        : null;
    narrowedSeen = narrowedState;
    const last = current.narrowed ?? null;
    const next = fresh && !sameJson(fresh, last) ? fresh : last;
    if (
      allSearchMatchesLoaded !== current.allSearchMatchesLoaded ||
      next !== last
    ) {
      store.set({ capabilities, allSearchMatchesLoaded, narrowed: next });
    }
  };

  return {
    getState: store.get,
    subscribe: store.subscribe,
    start: () => {
      const stopRows = rows.watch(derive);
      const stopNarrowed = narrowed?.subscribe(derive);
      derive();
      return () => {
        stopRows();
        stopNarrowed?.();
      };
    },
  };
}
