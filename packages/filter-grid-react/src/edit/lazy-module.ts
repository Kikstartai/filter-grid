import { createStore, type Store } from "@kikstart/filter-grid";

export interface ModuleLoad<T> {
  module: T | null;
  failed: boolean;
}

export interface LazyModule<T> {
  state: Store<ModuleLoad<T>>;
  load: () => Promise<T | null>;
  preload: () => void;
}

// A failed fetch is not kept: the next press fetches again, but nothing retries on its own.
export function createLazyModule<T>(importer: () => Promise<T>): LazyModule<T> {
  const state = createStore<ModuleLoad<T>>({ module: null, failed: false });
  let loading: Promise<T | null> | null = null;
  const load = (): Promise<T | null> => {
    const { module } = state.get();
    if (module !== null) {
      return Promise.resolve(module);
    }
    loading ??= importer().then(
      (loaded) => {
        loading = null;
        state.set({ module: loaded, failed: false });
        return loaded;
      },
      () => {
        loading = null;
        state.set({ module: null, failed: true });
        return null;
      },
    );
    return loading;
  };
  return {
    state,
    load,
    preload: () => {
      if (!state.get().failed) {
        void load();
      }
    },
  };
}
