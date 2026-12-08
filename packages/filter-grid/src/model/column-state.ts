import { createStore } from "./store.ts";
import type { BaseFieldDef } from "./grid-def.ts";
import type { PanelPersistence } from "./panel-state.ts";
import type { RowPanelPersistence } from "./row-panel-state.ts";
import type { ColumnState, ViewPersistence } from "./saved-views.ts";
import { LAYOUT_KERNEL } from "./layout-kernel.ts";

export type { ColumnState };
export type { GridColumn } from "./layout-kernel.ts";

export const {
  COLUMN_MIN_WIDTH,
  COLUMN_MAX_WIDTH,
  COLUMN_DEFAULT_WIDTH,
  estimateHeaderWidth,
  clampWidth,
  defaultColumns,
  normalizeColumns,
  layoutColumns,
} = LAYOUT_KERNEL;
export const RESIZE_STEP = 10;
export const RESIZE_LARGE_STEP = 50;
const COLUMN_SAVE_DELAY_MS = 200;

export interface ResizeSession {
  key: string;
  startWidth: number;
}

export interface ColumnPersistence {
  load: () => unknown | Promise<unknown>;
  save: (columns: ColumnState[]) => void | Promise<void>;
  immediate?: boolean;
}

export const NO_PERSISTENCE: ColumnPersistence &
  ViewPersistence &
  PanelPersistence &
  RowPanelPersistence = {
  load: () => null,
  save: () => undefined,
};

export type ColumnUpdate = (columns: ColumnState[]) => ColumnState[];

export function beginResize(key: string, width: number): ResizeSession {
  return { key, startWidth: width };
}

export function resizeWidth(
  session: ResizeSession,
  delta: number,
  rtl = false,
): number {
  return clampWidth(session.startWidth + (rtl ? -delta : delta));
}

export function cancelResize(session: ResizeSession): number {
  return session.startWidth;
}

export function stepWidth(
  width: number,
  key: string,
  large: boolean,
  rtl = false,
): number {
  const step = large ? RESIZE_LARGE_STEP : RESIZE_STEP;
  const shrink = rtl ? "ArrowRight" : "ArrowLeft";
  const grow = rtl ? "ArrowLeft" : "ArrowRight";
  if (key === shrink) {
    return clampWidth(width - step);
  }
  if (key === grow) {
    return clampWidth(width + step);
  }
  return width;
}

export function patchColumn(
  columns: ColumnState[],
  key: string,
  patch: Partial<ColumnState>,
): ColumnState[] {
  return columns.map((column) =>
    column.key === key ? { ...column, ...patch } : column,
  );
}

export function reorderColumns(
  columns: ColumnState[],
  keys: string[],
): ColumnState[] {
  const queue = keys.flatMap(
    (key) => columns.find((column) => column.key === key) ?? [],
  );
  return columns.map((column) =>
    keys.includes(column.key) ? (queue.shift() ?? column) : column,
  );
}

export interface LocalStoragePersistence<T> {
  load: () => unknown;
  save: (value: T) => void;
  immediate: true;
}

export interface ImmediateLoad {
  value: unknown;
}

// A promise from an `immediate` load is the application's async persistence, so the store restores it like any other.
export function loadImmediate(persistence: {
  immediate?: boolean;
  load: () => unknown;
}): ImmediateLoad | null {
  if (!persistence.immediate) {
    return null;
  }
  const value = persistence.load();
  return value instanceof Promise ? null : { value };
}

export function createLocalStoragePersistence<T = ColumnState[]>(
  storageKey: string,
): LocalStoragePersistence<T> {
  return {
    immediate: true,
    load: () => LAYOUT_KERNEL.readStoredValue(storageKey),
    save: (value) => {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(value));
      } catch {
        return;
      }
    },
  };
}

export interface ColumnStore {
  getColumns: () => ColumnState[];
  subscribe: (listener: () => void) => () => void;
  setColumns: (columns: ColumnState[]) => void;
  restore: () => Promise<void>;
}

export function createColumnStore(
  fields: BaseFieldDef[],
  persistence: ColumnPersistence,
): ColumnStore {
  const loaded = loadImmediate(persistence);
  const store = createStore(
    loaded
      ? LAYOUT_KERNEL.resolveSavedColumns(fields, loaded.value)
      : defaultColumns(fields),
  );
  let restored = loaded !== null;
  let restoring: Promise<void> | null = loaded ? Promise.resolve() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const set = (next: ColumnState[]) => {
    store.set(next);
    if (!restored) {
      return;
    }
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(
      () => void persistence.save(store.get()),
      COLUMN_SAVE_DELAY_MS,
    );
  };
  return {
    getColumns: store.get,
    subscribe: store.subscribe,
    setColumns: set,
    restore: () => {
      restoring ??= Promise.resolve()
        .then(persistence.load)
        .then(
          (loaded) => {
            restored = true;
            const stored = normalizeColumns(fields, loaded);
            if (stored) {
              set(stored);
            }
          },
          (error: unknown) => {
            restoring = null;
            throw error;
          },
        );
      return restoring;
    },
  };
}
