import type { DataSource } from "./data-source.ts";
import {
  getReorderField,
  readRowKey,
  resolveKeyField,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import {
  isMoveKey,
  MOVE_WRITES_MAX,
  normalizeRowKey,
  readMoveRowKey,
} from "./move-check.ts";
import { SourceError } from "./problems.ts";
import { toWireKey } from "./wire-value.ts";
import { PAGE_LIMIT_MAX } from "./query-object.ts";
import type { QueryState } from "./query-state.ts";
import type { RowStore } from "./row-store.ts";
import {
  planReorder,
  readRowRank,
  type MoveWrite,
  type RowMove,
} from "./reorder.ts";

function readKey(def: BaseGridDef, value: string): string | null {
  return isMoveKey(def, value) ? normalizeRowKey(def, value) : null;
}

// A moved row that cannot be a key is not found, and an anchor that cannot be one is gone, so every source refuses them as it refuses missing rows.
export function normalizeMoveId(def: BaseGridDef, id: string): string {
  const key = readKey(def, id);
  if (key === null) {
    throw new SourceError("unknown_row", { id });
  }
  return key;
}

export function normalizeRowMove(def: BaseGridDef, move: RowMove): RowMove {
  const anchorId = move.after ?? move.before;
  if (anchorId === null || anchorId === move.id) {
    throw new SourceError("invalid_value", { field: "id" });
  }
  const id = normalizeMoveId(def, move.id);
  const anchor = readKey(def, anchorId);
  if (anchor === null) {
    throw new SourceError("move_conflict");
  }
  if (anchor === id) {
    throw new SourceError("invalid_value", { field: "id" });
  }
  return {
    ...move,
    id,
    after: move.after === null ? null : anchor,
    before: move.after === null ? anchor : null,
  };
}

// A lane change keeps the row's rank, so its write only checks that the rank is still the one the browser read.
export function listLaneWrites(
  def: BaseGridDef,
  row: GridRow,
  lane: string,
): MoveWrite[] {
  const field = getReorderField(def)?.key;
  const rank = field === undefined ? null : readRowRank(row, field);
  return [{ id: readRowKey(def, row), expected: rank, rank, lane }];
}

export interface HeldRows {
  query: QueryState;
  rows: GridRow[];
  nextCursor: string | null;
}

interface PlannedMove {
  writes: MoveWrite[];
  complete: boolean;
}

function planMoveWrites(
  def: BaseGridDef,
  field: string,
  rows: GridRow[],
  move: RowMove,
  more: boolean,
): PlannedMove {
  const key = resolveKeyField(def);
  const found = new Map(rows.map((row) => [readMoveRowKey(def, row), row]));
  if (!found.has(move.id)) {
    throw new SourceError("unknown_row", { id: move.id });
  }
  const held = (id: string | null) => {
    const row = id === null ? undefined : found.get(id);
    return row ? readRowKey(def, row) : id;
  };
  const plan = planReorder(field, key, rows, {
    ...move,
    id: held(move.id) as string,
    after: held(move.after),
    before: held(move.before),
  });
  if (!plan.anchor) {
    throw new SourceError("move_conflict");
  }
  const beyond = rows.filter(
    (row) =>
      readMoveRowKey(def, row) !== move.id &&
      (readRowRank(row, field) ?? 0) >= (plan.high ?? Infinity),
  );
  // Rows load from the top, so the order is known past the anchor only up to the last row held; a neighbour or a spread window that reaches past it needs the next rows first.
  const complete =
    !more ||
    (plan.high === null
      ? plan.neighbour !== null || move.after === null
      : beyond.length > 0);
  const changed = new Map(
    plan.changed.map((row) => [readMoveRowKey(def, row), row]),
  );
  const writeOf = (id: string, lane?: string): MoveWrite => {
    const expected = readRowRank(found.get(id) as GridRow, field);
    const rank = changed.has(id)
      ? readRowRank(changed.get(id) as GridRow, field)
      : expected;
    return { id, expected, rank, ...(lane === undefined ? {} : { lane }) };
  };
  const checked = [plan.anchor, plan.neighbour].flatMap((row) =>
    row ? [readMoveRowKey(def, row)] : [],
  );
  const ids = [...new Set([move.id, ...changed.keys(), ...checked])];
  return {
    writes: ids.map((id) =>
      writeOf(id, id === move.id ? move.lane : undefined),
    ),
    complete,
  };
}

// A spread that would write more rows than a source takes in one list is refused before any source sees it.
function validateWriteLimit(writes: MoveWrite[]): MoveWrite[] {
  if (writes.length > MOVE_WRITES_MAX) {
    throw new SourceError("move_window_too_large", { limit: MOVE_WRITES_MAX });
  }
  return writes;
}

// Core computes every rank from the rows the browser holds, reading the rows after them once when the neighbour or the spread window reaches past what is loaded, so a move is at most one read and one write.
export async function planRowMove(
  def: BaseGridDef,
  source: DataSource,
  held: HeldRows,
  given: RowMove,
  extra: GridRow[] = [],
  signal: AbortSignal = new AbortController().signal,
): Promise<MoveWrite[]> {
  const field = getReorderField(def)?.key;
  if (field === undefined) {
    throw new SourceError("unsupported", { feature: "reorderRow" });
  }
  const move = normalizeRowMove(def, given);
  const known = new Set(held.rows.map((row) => readMoveRowKey(def, row)));
  const rows = [
    ...held.rows,
    ...extra.filter((row) => !known.has(readMoveRowKey(def, row))),
  ];
  const first = planMoveWrites(
    def,
    field,
    rows,
    move,
    held.nextCursor !== null,
  );
  if (first.complete || held.nextCursor === null) {
    return validateWriteLimit(first.writes);
  }
  const page = await source.fetchPage(
    { ...held.query, cursor: held.nextCursor },
    PAGE_LIMIT_MAX,
    signal,
  );
  const seen = new Set(rows.map((row) => readMoveRowKey(def, row)));
  const read = page.rows.filter((row) => !seen.has(readMoveRowKey(def, row)));
  const second = planMoveWrites(
    def,
    field,
    [...rows, ...read],
    move,
    page.nextCursor !== null,
  );
  if (!second.complete) {
    throw new SourceError("move_window_too_large", { limit: MOVE_WRITES_MAX });
  }
  return validateWriteLimit(second.writes);
}

// A spread that rewrote a row past those held, or ranked a held row above the last one, leaves the next page's cursor stale, so the rows are read again from the top.
export function isMoveCursorStale(
  def: BaseGridDef,
  held: HeldRows,
  changed: GridRow[],
  movedId: string,
): boolean {
  const field = getReorderField(def)?.key;
  if (held.nextCursor === null || field === undefined) {
    return false;
  }
  const moved = normalizeMoveId(def, movedId);
  const ranks = new Map(
    held.rows
      .filter((row) => readMoveRowKey(def, row) !== moved)
      .map((row) => [readMoveRowKey(def, row), readRowRank(row, field)]),
  );
  const top = [...ranks.values()].reduce<number>(
    (highest, rank) => Math.max(highest, rank ?? -Infinity),
    -Infinity,
  );
  return changed.some((row) => {
    const key = readMoveRowKey(def, row);
    if (key === moved) {
      return false;
    }
    return !ranks.has(key) || (readRowRank(row, field) ?? -Infinity) > top;
  });
}

export type MoveQueue = <T>(task: () => Promise<T>) => Promise<T>;

// Moves are saved one after another, each planned once the one before it is saved, from the ranks that save patched in; a failed one does not hold up the next.
export function createMoveQueue(): MoveQueue {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = last.then(task);
    last = run.catch(() => undefined);
    return run;
  };
}

// A refused ordered move, or any move refused as a conflict, may mean the ranks or lanes the browser holds are stale, so they are read again rather than trusted.
export function isStaleAfterRefusal(ordered: boolean, error: unknown): boolean {
  return (
    ordered || (error instanceof SourceError && error.code === "move_conflict")
  );
}

// The table's manual order: the row moves on screen at once, its save waits its turn, and the saved ranks are patched in unless the next page's cursor went stale or the save was refused, when the rows are read again.
export async function reorderHeldRow(
  def: BaseGridDef,
  source: DataSource,
  rows: RowStore,
  queue: MoveQueue,
  asked: RowMove,
): Promise<void> {
  const move = { ...asked, id: toWireKey(def, asked.id) };
  const moved = rows
    .getState()
    .rows.find((row) => readRowKey(def, row) === move.id);
  if (!moved) {
    return;
  }
  rows.removeRow(move.id);
  rows.insertRow(move.index, moved);
  let changed: GridRow[];
  try {
    changed = await queue(async () =>
      source.reorderRow(await planRowMove(def, source, rows.getState(), move)),
    );
  } catch (error) {
    if (isStaleAfterRefusal(true, error)) {
      rows.reload();
    }
    throw error;
  }
  if (isMoveCursorStale(def, rows.getState(), changed, move.id)) {
    rows.reload();
    return;
  }
  rows.patchRows(new Map(changed.map((row) => [readRowKey(def, row), row])));
}
