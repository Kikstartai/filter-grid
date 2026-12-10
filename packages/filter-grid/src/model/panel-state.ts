import { createStore } from "./store.ts";

export interface PanelStore {
  getOpen: () => boolean | null;
  subscribe: (listener: () => void) => () => void;
  setOpen: (open: boolean | null) => void;
}

export function normalizeSidebarOpen(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function createPanelStore(initial: boolean | null = null): PanelStore {
  const store = createStore<boolean | null>(initial);
  return {
    getOpen: store.get,
    subscribe: store.subscribe,
    setOpen: store.set,
  };
}
