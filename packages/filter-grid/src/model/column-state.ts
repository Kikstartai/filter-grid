import type { BaseFieldDef } from "./grid-def.ts";
import type { ColumnState } from "./saved-views.ts";
import { createStore } from "./store.ts";

export type { ColumnState };

export type LayoutField = Pick<
  BaseFieldDef,
  "key" | "label" | "width" | "hidden" | "pinned"
>;

export interface GridColumn<F extends LayoutField = BaseFieldDef> {
  field: F;
  width: number;
  minWidth: number;
  pinned: boolean;
  start: number;
}

export const COLUMN_MIN_WIDTH = 60;
export const COLUMN_MAX_WIDTH = 600;
export const COLUMN_DEFAULT_WIDTH = 150;
const HEADER_LABEL_CHAR_WIDTH = 10;
const HEADER_CHROME_WIDTH = 60;

export function estimateHeaderWidth(field: Pick<LayoutField, "label">): number {
  return Math.ceil(
    field.label.length * HEADER_LABEL_CHAR_WIDTH + HEADER_CHROME_WIDTH,
  );
}

export function listEstimatedFloors(
  fields: LayoutField[],
): Record<string, number> {
  return Object.fromEntries(
    fields.map((field) => [field.key, estimateHeaderWidth(field)]),
  );
}

export function clampWidth(width: number): number {
  return Math.min(
    COLUMN_MAX_WIDTH,
    Math.max(COLUMN_MIN_WIDTH, Math.round(width)),
  );
}

export function defaultColumns(fields: LayoutField[]): ColumnState[] {
  return fields.map((field) => ({
    key: field.key,
    width: clampWidth(field.width ?? COLUMN_DEFAULT_WIDTH),
    visible: !field.hidden,
    pinned: field.pinned === true,
  }));
}

function normalizeColumn(
  fallback: ColumnState,
  stored: Partial<ColumnState>,
): ColumnState {
  return {
    key: fallback.key,
    width:
      typeof stored.width === "number" && Number.isFinite(stored.width)
        ? clampWidth(stored.width)
        : fallback.width,
    visible:
      typeof stored.visible === "boolean" ? stored.visible : fallback.visible,
    pinned:
      typeof stored.pinned === "boolean" ? stored.pinned : fallback.pinned,
  };
}

export function normalizeColumns(
  fields: LayoutField[],
  stored: unknown,
): ColumnState[] | null {
  if (!Array.isArray(stored)) {
    return null;
  }
  const defaults = defaultColumns(fields);
  const known = stored.flatMap((item: unknown) => {
    const candidate = (
      typeof item === "object" && item !== null ? item : {}
    ) as Partial<ColumnState>;
    const fallback = defaults.find((column) => column.key === candidate.key);
    return fallback ? [normalizeColumn(fallback, candidate)] : [];
  });
  const unique = known.filter(
    (column, index) =>
      known.findIndex((other) => other.key === column.key) === index,
  );
  return [
    ...unique,
    ...defaults.filter(
      (column) => !unique.some((other) => other.key === column.key),
    ),
  ];
}

export function resolveSavedColumns(
  fields: LayoutField[],
  stored: unknown,
): ColumnState[] {
  return normalizeColumns(fields, stored) ?? defaultColumns(fields);
}

export function layoutColumns<F extends LayoutField>(
  fields: F[],
  columns: ColumnState[],
  floors: Record<string, number> = {},
): GridColumn<F>[] {
  const visible = columns.filter((column) => column.visible);
  const ordered = [
    ...visible.filter((column) => column.pinned),
    ...visible.filter((column) => !column.pinned),
  ];
  let start = 0;
  return ordered.flatMap((column) => {
    const field = fields.find((item) => item.key === column.key);
    if (!field) {
      return [];
    }
    const floor = Math.min(floors[column.key] ?? 0, COLUMN_MAX_WIDTH);
    const minWidth = Math.max(COLUMN_MIN_WIDTH, floor);
    const width = Math.max(column.width, minWidth);
    const placed = {
      field,
      width,
      minWidth,
      pinned: column.pinned,
      start: column.pinned ? start : 0,
    };
    start += column.pinned ? width : 0;
    return [placed];
  });
}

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
