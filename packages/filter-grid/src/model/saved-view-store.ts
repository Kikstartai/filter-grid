import { createStore } from "./store.ts";
import {
  normalizeSavedViews,
  type SavedView,
  type ViewPersistence,
} from "./saved-views.ts";
import type { BaseFieldDef } from "./grid-def.ts";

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

function normalizeViewColumns(
  fields: BaseFieldDef[],
  views: SavedView[],
): SavedView[] {
  return views.map((view) => ({
    ...view,
    columns: normalizeColumns(fields, view.columns) ?? defaultColumns(fields),
  }));
}

function ignoreFailure(): void {
  return;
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
      void Promise.resolve(persistence.save(views)).catch(ignoreFailure);
    },
    setApplied: (appliedId) => {
      if (appliedId !== store.get().appliedId) {
        store.set({ ...store.get(), appliedId });
      }
    },
    restore: () => {
      // A failed load is retried by the next action rather than read as an empty list, which a save would then write over the stored views.
      restoring ??= Promise.resolve()
        .then(persistence.load)
        .then(
          (stored) =>
            store.set({
              ...store.get(),
              views: normalizeViewColumns(fields, normalizeSavedViews(stored)),
            }),
          (error: unknown) => {
            restoring = null;
            throw error;
          },
        );
      return restoring;
    },
  };
}
