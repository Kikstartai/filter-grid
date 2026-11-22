import type {
  DataSourceCapabilities,
  NarrowedResult,
  NarrowedState,
} from "./capabilities.ts";
import type { DataSource } from "./data-source.ts";
import { createQueryResource } from "./query-resource.ts";
import type { QueryState } from "./query-state.ts";
import type { QueryStore } from "./query-store.ts";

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
