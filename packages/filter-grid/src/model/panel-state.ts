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
  const store = createStore<boolean | null>(
    persistence.immediate
      ? LAYOUT_KERNEL.normalizeSidebarOpen(persistence.load())
      : null,
  );
  return {
    getOpen: store.get,
    subscribe: store.subscribe,
    setOpen: (open) => {
      store.set(open);
      void persistence.save(open);
    },
    restore: async () => {
      if (persistence.immediate) {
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
