import { loadImmediate } from "./column-state.ts";
import { LAYOUT_KERNEL, type RowPanelSize } from "./layout-kernel.ts";
import { createStore } from "./store.ts";

export type { RowPanelSize };
export const { ROW_PANEL_WIDTH, ROW_PANEL_WIDE_WIDTH, resolveRowPanelWidth } =
  LAYOUT_KERNEL;
export const ROW_PANEL_MIN_WIDTH = 320;
export const ROW_PANEL_MAX_SHARE = 0.7;

export interface RowPanelPersistence {
  load: () => unknown | Promise<unknown>;
  save: (size: RowPanelSize) => void | Promise<void>;
  immediate?: boolean;
}

export interface RowPanelState extends RowPanelSize {
  mounted: number;
  holding: boolean;
}

export type RowPanelGuard = (leave: () => void) => boolean;

export interface RowPanelStore {
  get: () => RowPanelState;
  subscribe: (listener: () => void) => () => void;
  setWidth: (width: number) => void;
  setExpanded: (expanded: boolean) => void;
  attach: () => () => void;
  hold: (guard: RowPanelGuard) => () => void;
  leave: (go: () => void) => void;
  restore: () => Promise<void>;
}

const INITIAL: RowPanelState = {
  width: null,
  expanded: false,
  mounted: 0,
  holding: false,
};

export function createRowPanelStore(
  persistence: RowPanelPersistence,
): RowPanelStore {
  const loaded = loadImmediate(persistence);
  const saved = loaded
    ? LAYOUT_KERNEL.normalizeRowPanelSize(loaded.value)
    : null;
  const store = createStore<RowPanelState>({ ...INITIAL, ...saved });
  let touched = false;
  let guard: RowPanelGuard | null = null;
  const resize = (size: RowPanelSize) => {
    touched = true;
    store.set({ ...store.get(), ...size });
    void persistence.save(size);
  };
  return {
    get: store.get,
    subscribe: store.subscribe,
    setWidth: (width) => resize({ width: Math.round(width), expanded: false }),
    setExpanded: (expanded) => resize({ width: null, expanded }),
    attach: () => {
      store.set({ ...store.get(), mounted: store.get().mounted + 1 });
      return () => {
        store.set({ ...store.get(), mounted: store.get().mounted - 1 });
      };
    },
    hold: (next) => {
      guard = next;
      store.set({ ...store.get(), holding: true });
      return () => {
        if (guard === next) {
          guard = null;
          store.set({ ...store.get(), holding: false });
        }
      };
    },
    leave: (go) => {
      if (!guard?.(go)) {
        go();
      }
    },
    restore: async () => {
      if (loaded) {
        return;
      }
      const stored = LAYOUT_KERNEL.normalizeRowPanelSize(
        await persistence.load(),
      );
      if (stored && !touched) {
        store.set({ ...store.get(), ...stored });
      }
    },
  };
}
