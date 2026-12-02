import {
  getReorderField,
  isSameSort,
  type SortState,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import type { Problem } from "./problems.ts";
import type { QueryAction } from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";

export interface RowMove {
  id: string;
  index: number;
  after: string | null;
  before: string | null;
  lane?: string;
}

export type ReorderMode = "ready" | "switch" | "unavailable";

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

export function listManualOrder(def: BaseGridDef): SortState[] | null {
  const field = getReorderField(def)?.key;
  return field === undefined ? null : [{ field, direction: "asc" }];
}

export function isManualOrder(def: BaseGridDef, query: QueryState): boolean {
  const manual = listManualOrder(def);
  return manual !== null && isSameSort(query.sort, manual);
}

export function manualOrderAction(def: BaseGridDef): QueryAction | null {
  const [manual] = listManualOrder(def) ?? [];
  return manual ? { type: "setSort", ...manual } : null;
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
  if (query.group.length > 0) {
    return {
      mode: "unavailable",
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
    mode: "unavailable",
    problem: { code: "reorder_unsortable", params: { field } },
  };
}

function roundOrder(value: number): number {
  return Number(value.toPrecision(ORDER_DIGITS));
}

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
  if (String(a) === String(b)) {
    return 0;
  }
  return String(a) < String(b) ? -1 : 1;
}

function readOrder(row: GridRow, field: string): number | null {
  const value = row[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function compareOrder(
  field: string,
  key: string,
  a: GridRow,
  b: GridRow,
): number {
  return (
    (readOrder(a, field) ?? 0) - (readOrder(b, field) ?? 0) ||
    compareKeys(a[key], b[key])
  );
}

function renumber(field: string, rows: GridRow[]): GridRow[] {
  return rows.flatMap((row, at) =>
    readOrder(row, field) === at + 1 ? [] : [{ ...row, [field]: at + 1 }],
  );
}

export function numberRows(
  field: string,
  key: string,
  rows: GridRow[],
): GridRow[] {
  const last = rows.reduce(
    (most, row) => Math.max(most, readOrder(row, field) ?? 0),
    0,
  );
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

export function reorderRows(
  field: string,
  key: string,
  rows: GridRow[],
  move: RowMove,
): GridRow[] {
  const byKey = (id: string | null) =>
    rows.find((row) => String(row[key]) === id);
  const moved = byKey(move.id);
  const anchor = byKey(move.after ?? move.before);
  if (!moved || !anchor) {
    return [];
  }
  const sign = move.after === null ? -1 : 1;
  let neighbour: GridRow | null = null;
  for (const row of rows) {
    const beyond =
      row !== moved && compareOrder(field, key, row, anchor) * sign > 0;
    if (
      beyond &&
      (neighbour === null ||
        compareOrder(field, key, row, neighbour) * sign < 0)
    ) {
      neighbour = row;
    }
  }
  const [prev, next] = sign > 0 ? [anchor, neighbour] : [neighbour, anchor];
  const value = placeBetween(
    prev ? readOrder(prev, field) : null,
    next ? readOrder(next, field) : null,
  );
  if (value !== null) {
    return [{ ...moved, [field]: value }];
  }
  const rest = rows
    .filter((row) => row !== moved)
    .sort((a, b) => compareOrder(field, key, a, b));
  const place = rest.indexOf(anchor) + (sign > 0 ? 1 : 0);
  return renumber(field, [
    ...rest.slice(0, place),
    moved,
    ...rest.slice(place),
  ]);
}
