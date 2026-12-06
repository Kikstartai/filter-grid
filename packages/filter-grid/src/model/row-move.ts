import { normalizeOperand } from "./condition.ts";
import type { DataSource } from "./data-source.ts";
import {
  getField,
  getReorderField,
  readRowKey,
  resolveKeyField,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { SourceError } from "./problems.ts";
import { PAGE_LIMIT_MAX } from "./query-object.ts";
import type { QueryState } from "./query-state.ts";
import { isValidFieldValue } from "./query-validate.ts";
import {
  planReorder,
  readRowRank,
  type MoveWrite,
  type RowMove,
} from "./reorder.ts";

// A key is kept in the form Postgres prints it, so two spellings of one row are one row in every source.
export function normalizeRowKey(def: BaseGridDef, value: string): string {
  const field = getField(def, resolveKeyField(def));
  if (!field) {
    return value;
  }
  return field.type === "integer"
    ? BigInt(value).toString()
    : normalizeOperand(field, value);
}

function readKey(def: BaseGridDef, value: string): string | null {
  return isValidFieldValue(def, resolveKeyField(def), value)
    ? normalizeRowKey(def, value)
    : null;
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

function isRank(value: unknown): value is number | null {
  return (
    value === null || (typeof value === "number" && Number.isFinite(value))
  );
}

function isMoveWrite(value: unknown): value is MoveWrite {
  const write = (value ?? {}) as Partial<MoveWrite>;
  return (
    typeof write.id === "string" &&
    isRank(write.expected) &&
    isRank(write.rank) &&
    (write.lane === undefined || typeof write.lane === "string")
  );
}

// A write list may come straight from a request, so its shape and keys are checked before any source locks a row: the first write is the moved row, missing as unknown_row, and any other row that cannot be a key is gone, a move_conflict.
export function normalizeMoveWrites(
  def: BaseGridDef,
  given: unknown,
): MoveWrite[] {
  if (
    !Array.isArray(given) ||
    given.length === 0 ||
    !given.every(isMoveWrite)
  ) {
    throw new SourceError("invalid_value", { field: "writes" });
  }
  if (given.some((write) => write.lane !== undefined) && !def.laneField) {
    throw new SourceError("invalid_value", { field: "lane" });
  }
  const writes = given.map((write, at) => {
    const id = readKey(def, write.id);
    if (id === null) {
      throw at === 0
        ? new SourceError("unknown_row", { id: write.id })
        : new SourceError("move_conflict");
    }
    return {
      id,
      expected: write.expected,
      rank: write.rank,
      ...(write.lane === undefined ? {} : { lane: write.lane }),
    };
  });
  if (new Set(writes.map((write) => write.id)).size !== writes.length) {
    throw new SourceError("invalid_value", { field: "id" });
  }
  return writes;
}

// Whether a write changes its row, rather than only checking that the row still holds its rank.
export function isMoveWriteChange(write: MoveWrite): boolean {
  return write.rank !== write.expected || write.lane !== undefined;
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
  const found = new Map(rows.map((row) => [readRowKey(def, row), row]));
  if (!found.has(move.id)) {
    throw new SourceError("unknown_row", { id: move.id });
  }
  const plan = planReorder(field, key, rows, move);
  if (!plan.anchor) {
    throw new SourceError("move_conflict");
  }
  const beyond = rows.filter(
    (row) =>
      readRowKey(def, row) !== move.id &&
      (readRowRank(row, field) ?? 0) >= (plan.high ?? Infinity),
  );
  // Rows load from the top, so the order is known past the anchor only up to the last row held; a neighbour or a spread window that reaches past it needs the next rows first.
  const complete =
    !more ||
    (plan.high === null
      ? plan.neighbour !== null || move.after === null
      : beyond.length > 0);
  const changed = new Map(
    plan.changed.map((row) => [readRowKey(def, row), row]),
  );
  const writeOf = (id: string, lane?: string): MoveWrite => {
    const expected = readRowRank(found.get(id) as GridRow, field);
    const rank = changed.has(id)
      ? readRowRank(changed.get(id) as GridRow, field)
      : expected;
    return { id, expected, rank, ...(lane === undefined ? {} : { lane }) };
  };
  const checked = [plan.anchor, plan.neighbour].flatMap((row) =>
    row ? [readRowKey(def, row)] : [],
  );
  const ids = [...new Set([move.id, ...changed.keys(), ...checked])];
  return {
    writes: ids.map((id) =>
      writeOf(id, id === move.id ? move.lane : undefined),
    ),
    complete,
  };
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
  const known = new Set(held.rows.map((row) => readRowKey(def, row)));
  const rows = [
    ...held.rows,
    ...extra.filter((row) => !known.has(readRowKey(def, row))),
  ];
  const first = planMoveWrites(
    def,
    field,
    rows,
    move,
    held.nextCursor !== null,
  );
  if (first.complete || held.nextCursor === null) {
    return first.writes;
  }
  const page = await source.fetchPage(
    { ...held.query, cursor: held.nextCursor },
    PAGE_LIMIT_MAX,
    signal,
  );
  const seen = new Set(rows.map((row) => readRowKey(def, row)));
  const read = page.rows.filter((row) => !seen.has(readRowKey(def, row)));
  const second = planMoveWrites(
    def,
    field,
    [...rows, ...read],
    move,
    page.nextCursor !== null,
  );
  if (!second.complete) {
    throw new SourceError("move_window_too_large", { limit: PAGE_LIMIT_MAX });
  }
  return second.writes;
}
