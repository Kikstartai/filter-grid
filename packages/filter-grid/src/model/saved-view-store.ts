import { createStore } from "./store.ts";
import type { SavedView } from "./saved-views.ts";
import { isSameAppliedView, type AppliedView } from "./preset-views.ts";

export interface SavedViewsState {
  views: SavedView[];
  applied: AppliedView | null;
}

export interface SavedViewStore {
  getState: () => SavedViewsState;
  subscribe: (listener: () => void) => () => void;
  setViews: (views: SavedView[], applied: AppliedView | null) => void;
  setApplied: (applied: AppliedView | null) => void;
}

export function createSavedViewStore(): SavedViewStore {
  const store = createStore<SavedViewsState>({ views: [], applied: null });
  return {
    getState: store.get,
    subscribe: store.subscribe,
    setViews: (views, applied) => store.set({ views, applied }),
    setApplied: (applied) => {
      if (!isSameAppliedView(applied, store.get().applied)) {
        store.set({ ...store.get(), applied });
      }
    },
  };
}
