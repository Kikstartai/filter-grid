import {
  applyGridLayout,
  normalizeGridLayout,
  readStoreLayout,
  type GridLayout,
  type GridStateStores,
} from "./grid-state.ts";
import { listLayoutStyles, type LayoutDef } from "./layout-styles.ts";
import type { SavedViewStore } from "./saved-view-store.ts";
import type { SavedView } from "./saved-views.ts";

export interface StoredGrid {
  layout: Partial<GridLayout>;
  views: SavedView[];
}

export interface GridStorage {
  load: () => StoredGrid | Promise<StoredGrid>;
  save: (stored: StoredGrid) => void | Promise<void>;
}

export interface StorageStores extends Omit<GridStateStores, "query"> {
  views: SavedViewStore;
}

export interface StorageSync {
  ready: () => Promise<void>;
}

export const NO_STORAGE: GridStorage = {
  load: () => ({ layout: {}, views: [] }),
  save: () => undefined,
};

const COLUMN_SAVE_DELAY_MS = 200;

const LAYOUT_PARTS = [
  ["columns", "columns"],
  ["sidebar", "sidebar"],
  ["rowPanel", "row-panel"],
] as const;

function readItem(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

function writeItem(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

// A grid given its own storage drops the local styles, or FilterGridScript would keep painting the local layout over the application's.
export function clearLocalStyles(id: string): void {
  try {
    window.localStorage.removeItem(`filter-grid:${id}:styles`);
  } catch {
    return;
  }
}

export function createLocalGridStorage(def: LayoutDef): GridStorage {
  const key = (part: string) => `filter-grid:${def.id}:${part}`;
  const writeStyles = (layout: Partial<GridLayout>) => {
    writeItem(key("styles"), listLayoutStyles(def, layout));
  };
  return {
    load: () => {
      if (typeof window === "undefined") {
        return NO_STORAGE.load() as StoredGrid;
      }
      const raw = Object.fromEntries(
        LAYOUT_PARTS.map(([part, name]) => [part, readItem(key(name))]),
      );
      const layout = normalizeGridLayout(def.fields, raw);
      writeStyles(layout);
      return { layout, views: (readItem(key("views")) ?? []) as SavedView[] };
    },
    save: ({ layout, views }) => {
      for (const [part, name] of LAYOUT_PARTS) {
        if (layout[part] !== undefined && layout[part] !== null) {
          writeItem(key(name), layout[part]);
        }
      }
      writeItem(key("views"), views);
      writeStyles(layout);
    },
  };
}

function ignoreFailure(): void {
  return;
}

type LayoutPart = keyof GridLayout;

// The storage is read once, in the browser: a layout read synchronously is in the stores before the first render, and the saved views and an async layout arrive on the first `ready`; nothing is saved before then, and a save writes only the parts the user changed over what was stored.
export function createStorageSync(
  storage: GridStorage,
  stores: StorageStores,
  normalize: (stored: unknown) => StoredGrid,
): StorageSync {
  let loaded = false;
  let applying = false;
  let saved = "";
  let stored: Partial<GridLayout> = {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const changed = new Set<LayoutPart>();
  let seen = readStoreLayout(stores);
  // A store also announces what is not layout (the row panel mounting or holding an edit), which is no change of the user's.
  const hasChanged = (part: LayoutPart) =>
    JSON.stringify(readStoreLayout(stores)[part]) !==
    JSON.stringify(seen[part]);
  const snapshot = (): StoredGrid => {
    const current = readStoreLayout(stores);
    const layout: Partial<GridLayout> = { ...stored };
    for (const part of changed) {
      Object.assign(layout, { [part]: current[part] });
    }
    return { layout, views: stores.views.getState().views };
  };
  const applyLayout = (layout: Partial<GridLayout>) => {
    applying = true;
    applyGridLayout(
      stores,
      Object.fromEntries(
        Object.entries(layout).filter(
          ([part]) => !changed.has(part as LayoutPart),
        ),
      ),
    );
    applying = false;
    seen = readStoreLayout(stores);
  };
  const apply = ({ layout, views }: StoredGrid, withLayout: boolean) => {
    if (withLayout) {
      applyLayout(layout);
    }
    stored = layout;
    stores.views.setViews(views, stores.views.getState().applied);
    loaded = true;
    saved = JSON.stringify({ layout, views });
    save();
  };
  const first = ((): Promise<unknown> | StoredGrid | null => {
    if (typeof window === "undefined") {
      return null;
    }
    try {
      const value = storage.load();
      if (value instanceof Promise) {
        value.catch(ignoreFailure);
        return value;
      }
      const result = normalize(value);
      applyLayout(result.layout);
      return result;
    } catch {
      return null;
    }
  })();
  let pending = first;
  let restoring: Promise<void> | null = null;
  const save = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const next = snapshot();
    const text = JSON.stringify(next);
    if (!loaded || text === saved) {
      return;
    }
    saved = text;
    void Promise.resolve()
      .then(() => storage.save(next))
      .catch(() => {
        if (saved === text) {
          saved = "";
        }
      });
  };
  const schedule = (part: LayoutPart | null, delay: number) => {
    if (applying) {
      return;
    }
    if (part) {
      if (!hasChanged(part)) {
        return;
      }
      changed.add(part);
      seen = readStoreLayout(stores);
    }
    if (!loaded) {
      return;
    }
    if (delay === 0) {
      save();
      return;
    }
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(save, delay);
  };
  stores.columns.subscribe(() => schedule("columns", COLUMN_SAVE_DELAY_MS));
  stores.sidebar.subscribe(() => schedule("sidebar", 0));
  stores.rowPanel.subscribe(() => schedule("rowPanel", 0));
  stores.views.subscribe(() => schedule(null, 0));
  return {
    // A failed load is retried by the next call rather than read as nothing, which a save would then write over what is stored.
    ready: () => {
      restoring ??= (async () => {
        const given = pending;
        pending = null;
        if (given !== null && !(given instanceof Promise)) {
          apply(given, false);
          return;
        }
        const value = await (given ?? storage.load());
        apply(normalize(value), true);
      })().catch((error: unknown) => {
        restoring = null;
        throw error;
      });
      return restoring;
    },
  };
}
