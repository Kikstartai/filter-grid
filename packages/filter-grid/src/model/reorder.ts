import {
  getReorderField,
  isSameSort,
  type SortState,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import {
  addDecimal,
  ceilDecimal,
  compareDecimal,
  decimalOf,
  divideTruncated,
  floorDecimal,
  halveDecimal,
  roundSignificant,
  toDecimal,
  toDecimalNumber,
  ZERO,
  type Decimal,
} from "./decimal.ts";
import type { Problem } from "./problems.ts";
import { compareText } from "./text-order.ts";
import type { QueryAction } from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";

export interface RowMove {
  id: string;
  index: number;
  after: string | null;
  before: string | null;
  lane?: string;
}

// One row's new rank, written only if the row still holds the rank the browser read; the first write of a list is the moved row.
export interface MoveWrite {
  id: string;
  expected: number | null;
  rank: number | null;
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

// A spread rank is truncated to this many decimal places before it is rounded, a quotient Postgres reproduces exactly with div().
export const SPREAD_SCALE = 20;

function toRank(value: number): Decimal {
  return toDecimal(value) ?? ZERO;
}

function placeRanks(
  prev: Decimal | null,
  next: Decimal | null,
): Decimal | null {
  if (prev === null && next === null) {
    return decimalOf(1);
  }
  if (prev === null) {
    return addDecimal(ceilDecimal(next as Decimal), decimalOf(-1));
  }
  if (next === null) {
    return addDecimal(floorDecimal(prev), decimalOf(1));
  }
  const value = roundSignificant(
    halveDecimal(addDecimal(prev, next)),
    ORDER_DIGITS,
  );
  return compareDecimal(prev, value) < 0 && compareDecimal(value, next) < 0
    ? value
    : null;
}

export function placeBetween(
  prev: number | null,
  next: number | null,
): number | null {
  const value = placeRanks(
    prev === null ? null : toRank(prev),
    next === null ? null : toRank(next),
  );
  return value === null ? null : toDecimalNumber(value);
}

// The i-th of count ranks spread evenly over the two units above low.
export function spreadRank(low: Decimal, at: number, count: number): Decimal {
  const step = divideTruncated(
    2n * BigInt(at),
    BigInt(count + 1),
    SPREAD_SCALE,
  );
  return roundSignificant(addDecimal(low, step), ORDER_DIGITS);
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
  return compareText(String(a), String(b));
}

function readOrder(row: GridRow, field: string): number | null {
  const value = row[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function readRowRank(row: GridRow, field: string): number | null {
  return readOrder(row, field);
}

function readRank(row: GridRow, field: string): Decimal {
  return toRank(readOrder(row, field) ?? 0);
}

function compareOrder(
  field: string,
  key: string,
  a: GridRow,
  b: GridRow,
): number {
  return (
    compareDecimal(readRank(a, field), readRank(b, field)) ||
    compareKeys(a[key], b[key])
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

// With no rank between the anchor and its neighbour, the rows ranked from the lower one's floor up to two units above it are spread evenly over that window, the moved row among them beside its anchor; the database writes the same window.
function spreadWindow(
  field: string,
  key: string,
  rows: GridRow[],
  moved: GridRow,
  anchor: GridRow,
  low: Decimal,
  down: boolean,
): GridRow[] {
  const high = addDecimal(low, decimalOf(2));
  const packed = rows
    .filter((row) => {
      const rank = readRank(row, field);
      return (
        row !== moved &&
        compareDecimal(rank, low) >= 0 &&
        compareDecimal(rank, high) < 0
      );
    })
    .sort((a, b) => compareOrder(field, key, a, b));
  const at = packed.indexOf(anchor) + (down ? 1 : 0);
  const placed = [...packed.slice(0, at), moved, ...packed.slice(at)];
  return placed.map((row, index) => ({
    ...row,
    [field]: toDecimalNumber(spreadRank(low, index + 1, placed.length)),
  }));
}

export interface ReorderPlan {
  changed: GridRow[];
  anchor: GridRow | null;
  neighbour: GridRow | null;
  high: number | null;
}

// The moved row and its anchor are present; the caller refuses a move without them before it gets here.
export function reorderRows(
  field: string,
  key: string,
  rows: GridRow[],
  move: RowMove,
): GridRow[] {
  return planReorder(field, key, rows, move).changed;
}

// The rows a move rewrites, the anchor and the neighbour it was placed between, and the top of the spread window when the gap ran out.
export function planReorder(
  field: string,
  key: string,
  rows: GridRow[],
  move: RowMove,
): ReorderPlan {
  const byKey = (id: string | null) =>
    rows.find((row) => String(row[key]) === id);
  const moved = byKey(move.id);
  const anchor = byKey(move.after ?? move.before) ?? null;
  if (!moved || !anchor) {
    return { changed: [], anchor, neighbour: null, high: null };
  }
  const down = move.after !== null;
  const sign = down ? 1 : -1;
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
  const [prev, next] = down ? [anchor, neighbour] : [neighbour, anchor];
  const value = placeRanks(
    prev ? readRank(prev, field) : null,
    next ? readRank(next, field) : null,
  );
  if (value !== null) {
    return {
      changed: [{ ...moved, [field]: toDecimalNumber(value) }],
      anchor,
      neighbour,
      high: null,
    };
  }
  const anchorRank = readRank(anchor, field);
  const neighbourRank = neighbour ? readRank(neighbour, field) : anchorRank;
  const lower =
    compareDecimal(anchorRank, neighbourRank) < 0 ? anchorRank : neighbourRank;
  const low = floorDecimal(lower);
  return {
    changed: spreadWindow(field, key, rows, moved, anchor, low, down),
    anchor,
    neighbour,
    high: toDecimalNumber(addDecimal(low, decimalOf(2))),
  };
}
