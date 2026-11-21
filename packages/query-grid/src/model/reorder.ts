import {
  getReorderField,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import type { Problem } from "./problems.ts";
import type { QueryAction } from "./query-actions.ts";
import { listThenBy, type QueryState } from "./query-state.ts";

export interface RowMove {
  id: string;
  index: number;
  after: string | null;
  before: string | null;
}

export type ReorderMode = "ready" | "switch" | "held";

export interface ReorderState {
  mode: ReorderMode;
  problem: Problem | null;
}

export type ReorderCode = "reorder_grouped" | "reorder_unsortable";

export const REORDER_CODES: readonly ReorderCode[] = [
  "reorder_grouped",
  "reorder_unsortable",
];

// A value with at most this many significant digits prints back exactly from a double, so a keyset cursor read as float8 lands on the row it came from.
export const ORDER_DIGITS = 15;

export function canReorder(def: BaseGridDef): boolean {
  return getReorderField(def) !== null;
}

export function isManualOrder(def: BaseGridDef, query: QueryState): boolean {
  const field = getReorderField(def)?.key;
  return (
    field !== undefined &&
    query.sort.field === field &&
    query.sort.direction === "asc" &&
    listThenBy(query).length === 0
  );
}

export function manualOrderAction(def: BaseGridDef): QueryAction | null {
  const field = getReorderField(def)?.key;
  return field === undefined
    ? null
    : { type: "setSort", field, direction: "asc" };
}

export function resolveReorderState(
  def: BaseGridDef,
  query: QueryState,
  sortable: boolean,
): ReorderState | null {
  const field = getReorderField(def)?.key;
  if (field === undefined) {
    return null;
  }
  if (query.group !== null) {
    return {
      mode: "held",
      problem: { code: "reorder_grouped", params: { field } },
    };
  }
  if (isManualOrder(def, query)) {
    return { mode: "ready", problem: null };
  }
  if (sortable) {
    return { mode: "switch", problem: null };
  }
  return {
    mode: "held",
    problem: { code: "reorder_unsortable", params: { field } },
  };
}

function roundOrder(value: number): number {
  return Number(value.toPrecision(ORDER_DIGITS));
}

// Halfway between two neighbours, kept to digits a double prints back exactly; null when no such value fits between them.
export function placeBetween(
  prev: number | null,
  next: number | null,
): number | null {
  if (prev === null && next === null) {
    return 1;
  }
  if (prev === null) {
    return Math.ceil(next as number) - 1;
  }
  if (next === null) {
    return Math.floor(prev) + 1;
  }
  const value = roundOrder((prev + next) / 2);
  return prev < value && value < next ? value : null;
}

function without(ids: string[], id: string): string[] {
  return ids.filter((item) => item !== id);
}

export function resolveRowMove(
  previous: string[],
  next: string[],
): RowMove | null {
  const from = previous.findIndex((id, at) => id !== next[at]);
  if (from < 0 || previous.length !== next.length) {
    return null;
  }
  const id = [previous[from], next[from]].find(
    (candidate) =>
      without(previous, candidate).join("\u0000") ===
      without(next, candidate).join("\u0000"),
  );
  if (id === undefined) {
    return null;
  }
  const index = next.indexOf(id);
  return {
    id,
    index,
    after: next[index - 1] ?? null,
    before: next[index + 1] ?? null,
  };
}

function compareKeys(a: GridValue, b: GridValue): number {
  if (typeof a === "number" && typeof b === "number") {
    return a - b;
  }
  return String(a) < String(b) ? -1 : 1;
}

function readOrder(row: GridRow, field: string): number | null {
  const value = row[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sortByOrder(field: string, key: string, rows: GridRow[]): GridRow[] {
  return [...rows].sort(
    (a, b) =>
      (readOrder(a, field) ?? 0) - (readOrder(b, field) ?? 0) ||
      compareKeys(a[key], b[key]),
  );
}

function renumber(field: string, rows: GridRow[]): GridRow[] {
  return rows.flatMap((row, at) =>
    readOrder(row, field) === at + 1 ? [] : [{ ...row, [field]: at + 1 }],
  );
}

// Rows with no order value follow the last one, in key order.
export function numberRows(
  field: string,
  key: string,
  rows: GridRow[],
): GridRow[] {
  const valued = rows.filter((row) => readOrder(row, field) !== null);
  const last = Math.max(0, ...valued.map((row) => readOrder(row, field) ?? 0));
  const loose = rows
    .filter((row) => readOrder(row, field) === null)
    .sort((a, b) => compareKeys(a[key], b[key]));
  const placed = new Map(
    loose.map((row, at) => [
      row,
      { ...row, [field]: Math.floor(last) + at + 1 },
    ]),
  );
  return rows.map((row) => placed.get(row) ?? row);
}

// The moved row takes the value halfway between its new neighbours in the whole list, so one row is written; when no value fits between them, the whole list is numbered afresh.
export function reorderRows(
  field: string,
  key: string,
  rows: GridRow[],
  move: RowMove,
): GridRow[] {
  const sorted = sortByOrder(field, key, rows);
  const moved = sorted.find((row) => String(row[key]) === move.id);
  const anchor = move.after ?? move.before;
  if (!moved || anchor === null) {
    return [];
  }
  const rest = sorted.filter((row) => row !== moved);
  const at = rest.findIndex((row) => String(row[key]) === anchor);
  if (at < 0) {
    return [];
  }
  const place = move.after === null ? at : at + 1;
  const prev = rest[place - 1];
  const next = rest[place];
  const value = placeBetween(
    prev ? readOrder(prev, field) : null,
    next ? readOrder(next, field) : null,
  );
  if (value !== null) {
    return [{ ...moved, [field]: value }];
  }
  return renumber(field, [
    ...rest.slice(0, place),
    moved,
    ...rest.slice(place),
  ]);
}
