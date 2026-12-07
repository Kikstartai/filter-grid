import { createStore } from "./store.ts";

export interface PanelPersistence {
  load: () => unknown | Promise<unknown>;
  save: (open: boolean) => void | Promise<void>;
}

export interface PanelStore {
  getOpen: () => boolean | null;
  subscribe: (listener: () => void) => () => void;
  setOpen: (open: boolean) => void;
  restore: () => Promise<void>;
}

// Null until the user or the stored value says, so the server and the first browser render agree on the presentation's own default.
export function createPanelStore(persistence: PanelPersistence): PanelStore {
  const store = createStore<boolean | null>(null);
  return {
    getOpen: store.get,
    subscribe: store.subscribe,
    setOpen: (open) => {
      store.set(open);
      void persistence.save(open);
    },
    restore: async () => {
      const stored = await persistence.load();
      if (typeof stored === "boolean" && store.get() === null) {
        store.set(stored);
      }
    },
  };
}
