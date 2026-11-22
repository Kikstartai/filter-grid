import {
  createStore,
  normalizeSavedViews,
  type BaseFieldDef,
  type SavedView,
  type ViewPersistence,
} from "@kikstart/query-grid";

import { defaultColumns, normalizeColumns } from "./column-state.ts";

export interface SavedViewsState {
  views: SavedView[];
  appliedId: string | null;
}

export interface SavedViewStore {
  getState: () => SavedViewsState;
  subscribe: (listener: () => void) => () => void;
  setViews: (views: SavedView[], appliedId: string | null) => void;
  setApplied: (appliedId: string | null) => void;
  restore: () => Promise<void>;
}

export function normalizeViewColumns(
  fields: BaseFieldDef[],
  views: SavedView[],
): SavedView[] {
  return views.map((view) => ({
    ...view,
    columns: normalizeColumns(fields, view.columns) ?? defaultColumns(fields),
  }));
}

export function createSavedViewStore(
  fields: BaseFieldDef[],
  persistence: ViewPersistence,
): SavedViewStore {
  const store = createStore<SavedViewsState>({ views: [], appliedId: null });
  let restoring: Promise<void> | null = null;
  return {
    getState: store.get,
    subscribe: store.subscribe,
    setViews: (views, appliedId) => {
      store.set({ views, appliedId });
      void persistence.save(views);
    },
    setApplied: (appliedId) => {
      if (appliedId !== store.get().appliedId) {
        store.set({ ...store.get(), appliedId });
      }
    },
    restore: () => {
      restoring ??= (async () => {
        const stored = await Promise.resolve()
          .then(persistence.load)
          .catch(() => null);
        store.set({
          ...store.get(),
          views: normalizeViewColumns(fields, normalizeSavedViews(stored)),
        });
      })();
      return restoring;
    },
  };
}
