import { createStore } from "./store.ts";

export const ROW_PANEL_WIDTH = 420;
export const ROW_PANEL_WIDE_WIDTH = 720;
export const ROW_PANEL_MIN_WIDTH = 320;
export const ROW_PANEL_MAX_SHARE = 0.7;

export interface RowPanelSize {
  width: number | null;
  expanded: boolean;
}

export interface RowPanelPersistence {
  load: () => unknown | Promise<unknown>;
  save: (size: RowPanelSize) => void | Promise<void>;
}

export interface RowPanelState extends RowPanelSize {
  mounted: number;
  holding: boolean;
}

// Asked before the panel leaves its row; true when it holds the leave, to run it later or never.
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

function normalizeRowPanelSize(value: unknown): RowPanelSize | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { width, expanded } = value as Record<string, unknown>;
  const sized =
    width === null || (typeof width === "number" && Number.isFinite(width));
  if (!sized || typeof expanded !== "boolean") {
    return null;
  }
  return { width: width as number | null, expanded };
}

export function resolveRowPanelWidth(size: RowPanelSize): number {
  if (size.width !== null) {
    return size.width;
  }
  return size.expanded ? ROW_PANEL_WIDE_WIDTH : ROW_PANEL_WIDTH;
}

export function createRowPanelStore(
  persistence: RowPanelPersistence,
): RowPanelStore {
  const store = createStore<RowPanelState>(INITIAL);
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
      const stored = normalizeRowPanelSize(await persistence.load());
      if (stored && !touched) {
        store.set({ ...store.get(), ...stored });
      }
    },
  };
}
