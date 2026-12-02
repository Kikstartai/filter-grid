import type { DataSource } from "./data-source.ts";
import type { SourceLimits } from "./limits.ts";
import { createStore, type Listener } from "./store.ts";

export interface LimitsStore {
  getState: () => SourceLimits | null;
  subscribe: (listener: Listener) => () => void;
}

export function createLimitsStore(source: DataSource): LimitsStore {
  const limits = createStore<SourceLimits | null>(null);
  let started = false;
  const load = async () => {
    try {
      limits.set(await source.fetchLimits(new AbortController().signal));
    } catch {
      started = false;
    }
  };
  return {
    getState: limits.get,
    subscribe: (listener) => {
      if (!started) {
        started = true;
        void load();
      }
      return limits.subscribe(listener);
    },
  };
}
