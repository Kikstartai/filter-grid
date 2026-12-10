import { PERSISTED_LAYOUT, type RowPanelSize } from "./persisted-layout.ts";
import { createStore } from "./store.ts";

export type { RowPanelSize };
export const {
  ROW_PANEL_WIDTH,
  ROW_PANEL_WIDE_WIDTH,
  normalizeRowPanelSize,
  resolveRowPanelWidth,
} = PERSISTED_LAYOUT;
export const ROW_PANEL_MIN_WIDTH = 320;
export const ROW_PANEL_MAX_SHARE = 0.7;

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
  setSize: (size: RowPanelSize) => void;
  attach: () => () => void;
  hold: (guard: RowPanelGuard) => () => void;
  leave: (go: () => void) => void;
}

const INITIAL: RowPanelState = {
  width: null,
  expanded: false,
  mounted: 0,
  holding: false,
};

export const DEFAULT_ROW_PANEL_SIZE: RowPanelSize = {
  width: null,
  expanded: false,
};

export function createRowPanelStore(
  initial: RowPanelSize = DEFAULT_ROW_PANEL_SIZE,
): RowPanelStore {
  const store = createStore<RowPanelState>({ ...INITIAL, ...initial });
  let guard: RowPanelGuard | null = null;
  const resize = (size: RowPanelSize) => {
    store.set({ ...store.get(), ...size });
  };
  return {
    get: store.get,
    subscribe: store.subscribe,
    setWidth: (width) => resize({ width: Math.round(width), expanded: false }),
    setExpanded: (expanded) => resize({ width: null, expanded }),
    setSize: (size) => resize({ width: size.width, expanded: size.expanded }),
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
  };
}
