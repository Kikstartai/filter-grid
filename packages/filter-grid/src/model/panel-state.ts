import { loadImmediate } from "./column-state.ts";
import { LAYOUT_KERNEL } from "./layout-kernel.ts";
import { createStore } from "./store.ts";

export interface PanelPersistence {
  load: () => unknown | Promise<unknown>;
  save: (open: boolean) => void | Promise<void>;
  immediate?: boolean;
}

export interface PanelStore {
  getOpen: () => boolean | null;
  subscribe: (listener: () => void) => () => void;
  setOpen: (open: boolean) => void;
  restore: () => Promise<void>;
}

export function createPanelStore(persistence: PanelPersistence): PanelStore {
  const loaded = loadImmediate(persistence);
  const store = createStore<boolean | null>(
    loaded ? LAYOUT_KERNEL.normalizeSidebarOpen(loaded.value) : null,
  );
  return {
    getOpen: store.get,
    subscribe: store.subscribe,
    setOpen: (open) => {
      store.set(open);
      void persistence.save(open);
    },
    restore: async () => {
      if (loaded) {
        return;
      }
      const stored = LAYOUT_KERNEL.normalizeSidebarOpen(
        await persistence.load(),
      );
      if (stored !== null && store.get() === null) {
        store.set(stored);
      }
    },
  };
}
