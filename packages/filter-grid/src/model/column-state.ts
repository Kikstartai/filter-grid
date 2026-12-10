import { PERSISTED_LAYOUT, type LayoutField } from "./persisted-layout.ts";
import type { ColumnState } from "./saved-views.ts";
import { createStore } from "./store.ts";

export type { ColumnState };
export type { GridColumn, LayoutField } from "./persisted-layout.ts";

export const {
  COLUMN_MIN_WIDTH,
  COLUMN_MAX_WIDTH,
  COLUMN_DEFAULT_WIDTH,
  estimateHeaderWidth,
  listEstimatedFloors,
  clampWidth,
  defaultColumns,
  normalizeColumns,
  resolveSavedColumns,
  layoutColumns,
} = PERSISTED_LAYOUT;

export const RESIZE_STEP = 10;
export const RESIZE_LARGE_STEP = 50;

export interface ResizeSession {
  key: string;
  startWidth: number;
}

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

export interface ColumnStore {
  getColumns: () => ColumnState[];
  subscribe: (listener: () => void) => () => void;
  setColumns: (columns: ColumnState[]) => void;
}

export function createColumnStore(
  fields: LayoutField[],
  initial: ColumnState[] = defaultColumns(fields),
): ColumnStore {
  const store = createStore(initial);
  return {
    getColumns: store.get,
    subscribe: store.subscribe,
    setColumns: store.set,
  };
}
