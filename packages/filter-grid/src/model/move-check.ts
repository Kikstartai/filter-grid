import { normalizeOperand } from "./condition.ts";
import { isTransitionAllowed } from "./edits.ts";
import {
  getField,
  getLaneField,
  getReorderField,
  readRowKey,
  resolveKeyField,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { SourceError } from "./problems.ts";
import { PAGE_LIMIT_MAX } from "./query-object.ts";
import { INTEGER, UUID } from "./query-validate.ts";
import { ORDER_DIGITS, readRowRank, type MoveWrite } from "./reorder.ts";

// The most writes core plans for one move, and so the longest list a source writes.
export const MOVE_WRITES_MAX = PAGE_LIMIT_MAX;

// A rank this close to zero or this large stays a normal double, so its 15 significant digits print back exactly in every source.
export const RANK_MAGNITUDE_MIN = 1e-307;
export const RANK_MAGNITUDE_MAX = 1e308;

export type MoveTest =
  | "list"
  | "lane_field"
  | "first_key"
  | "keys"
  | "repeated"
  | "first_row"
  | "held"
  | "step";

export interface MoveCheck {
  test: MoveTest;
  phase: "list" | "rows";
  code: string;
  params: Record<string, string>;
  param: "id" | "to" | null;
}

// A move is refused by the first check that fails, in this order, in every source: the list's shape and keys, then, with the named rows locked in key order, the moved row, every row's expected rank and every lane step.
export const MOVE_CHECKS: readonly MoveCheck[] = [
  {
    test: "list",
    phase: "list",
    code: "invalid_value",
    params: { field: "writes" },
    param: null,
  },
  {
    test: "lane_field",
    phase: "list",
    code: "invalid_value",
    params: { field: "lane" },
    param: null,
  },
  {
    test: "first_key",
    phase: "list",
    code: "unknown_row",
    params: {},
    param: "id",
  },
  {
    test: "keys",
    phase: "list",
    code: "move_conflict",
    params: {},
    param: null,
  },
  {
    test: "repeated",
    phase: "list",
    code: "invalid_value",
    params: { field: "id" },
    param: null,
  },
  {
    test: "first_row",
    phase: "rows",
    code: "unknown_row",
    params: {},
    param: "id",
  },
  {
    test: "held",
    phase: "rows",
    code: "move_conflict",
    params: {},
    param: null,
  },
  {
    test: "step",
    phase: "rows",
    code: "transition_refused",
    params: {},
    param: "to",
  },
];

export function toMoveProblem(check: MoveCheck, value: string): SourceError {
  return new SourceError(check.code, {
    ...check.params,
    ...(check.param === null ? {} : { [check.param]: value }),
  });
}

export type MoveKeyType = "id" | "integer" | "text";

export function resolveMoveKeyType(def: BaseGridDef): MoveKeyType {
  const type = getField(def, resolveKeyField(def))?.type;
  if (type === "id" || type === "integer" || type === "text") {
    return type;
  }
  throw new SourceError("unsupported", { feature: "moves" });
}

// A value names a row when it can be the key: a UUID, an integer of at most 15 digits, or any text but the empty one.
export function isMoveKey(def: BaseGridDef, value: string): boolean {
  const type = resolveMoveKeyType(def);
  switch (type) {
    case "id":
      return UUID.test(value);
    case "integer":
      return INTEGER.test(value);
    case "text":
      return value !== "";
    default: {
      const unknown: never = type;
      throw new Error(`unknown key type ${String(unknown)}`);
    }
  }
}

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

// A held row is matched to a move by its key in the same form, so a row the application spells another way is still found.
export function readMoveRowKey(def: BaseGridDef, row: GridRow): string {
  const key = readRowKey(def, row);
  return isMoveKey(def, key) ? normalizeRowKey(def, key) : key;
}

// A rank prints back exactly from a double when it holds at most 15 significant digits, the rule core plans every rank by.
export function isPlannedRank(rank: number): boolean {
  if (rank === 0) {
    return true;
  }
  const size = Math.abs(rank);
  return (
    size >= RANK_MAGNITUDE_MIN &&
    size <= RANK_MAGNITUDE_MAX &&
    Number(rank.toPrecision(ORDER_DIGITS)) === rank
  );
}

// Whether a write changes its row, rather than only checking that the row still holds its rank.
export function isMoveWriteChange(write: MoveWrite): boolean {
  return write.rank !== write.expected || write.lane !== undefined;
}

function isRank(value: unknown): value is number | null {
  return value === null || typeof value === "number";
}

// A rank is a number that prints back exactly unless it is the rank the row already holds, and only a def without a reorder field takes a null one.
function isWrittenRank(def: BaseGridDef, write: MoveWrite): boolean {
  if (write.rank === null) {
    return getReorderField(def) === null;
  }
  return write.rank === write.expected || isPlannedRank(write.rank);
}

function isWrite(def: BaseGridDef, value: unknown): value is MoveWrite {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const write = value as Partial<MoveWrite>;
  return (
    typeof write.id === "string" &&
    isRank(write.expected) &&
    isRank(write.rank) &&
    isWrittenRank(def, write as MoveWrite) &&
    (write.lane === undefined || typeof write.lane === "string")
  );
}

interface MoveContext {
  def: BaseGridDef;
  given: unknown;
  writes: MoveWrite[];
  keys: string[] | null;
  rows: Map<string, GridRow>;
  transitions: [string, string][];
}

interface Failed {
  value: string;
}

// The keys are normalized once, after the key checks hold, since only a valid key normalizes.
function listKeys(context: MoveContext): string[] {
  context.keys ??= context.writes.map((write) =>
    normalizeRowKey(context.def, write.id),
  );
  return context.keys;
}

function validateMoveTest(test: MoveTest, context: MoveContext): Failed | null {
  const { def, rows, writes } = context;
  switch (test) {
    case "list": {
      const { given } = context;
      return Array.isArray(given) &&
        given.length >= 1 &&
        given.length <= MOVE_WRITES_MAX &&
        given.every((write) => isWrite(def, write))
        ? null
        : { value: "" };
    }
    case "lane_field":
      return def.laneField === undefined &&
        writes.some((write) => write.lane !== undefined)
        ? { value: "" }
        : null;
    case "first_key":
      return isMoveKey(def, writes[0].id) ? null : { value: writes[0].id };
    case "keys":
      return writes.every((write) => isMoveKey(def, write.id))
        ? null
        : { value: "" };
    case "repeated": {
      const keys = listKeys(context);
      return new Set(keys).size === keys.length ? null : { value: "" };
    }
    case "first_row": {
      const [first] = listKeys(context);
      return rows.has(first) ? null : { value: first };
    }
    case "held": {
      const rank = getReorderField(def)?.key;
      const keys = listKeys(context);
      return writes.some((write, at) => {
        const row = rows.get(keys[at]);
        return (
          row === undefined ||
          (rank !== undefined && readRowRank(row, rank) !== write.expected)
        );
      })
        ? { value: "" }
        : null;
    }
    case "step": {
      const lane = getLaneField(def)?.key;
      const keys = listKeys(context);
      const refused = writes.find((write, at) => {
        const from = lane === undefined ? null : rows.get(keys[at])?.[lane];
        return (
          lane !== undefined &&
          write.lane !== undefined &&
          String(from ?? "") !== write.lane &&
          !isTransitionAllowed(context.transitions, from ?? null, write.lane)
        );
      });
      return refused?.lane === undefined ? null : { value: refused.lane };
    }
    default: {
      const unknown: never = test;
      throw new Error(`unknown move test ${String(unknown)}`);
    }
  }
}

// The memory source's evaluation of the move checks over its rows by key: the list is read as JSON, the form every source receives it in, the first check that fails refuses the move, and the writes come back with their keys as Postgres prints them.
export function evaluateMoveChecks(
  def: BaseGridDef,
  given: unknown,
  rows: Map<string, GridRow>,
  transitions: [string, string][],
): MoveWrite[] {
  const read: unknown = JSON.parse(JSON.stringify(given ?? null));
  const context: MoveContext = {
    def,
    given: read,
    writes: read as MoveWrite[],
    keys: null,
    rows,
    transitions,
  };
  for (const check of MOVE_CHECKS) {
    const failed = validateMoveTest(check.test, context);
    if (failed) {
      throw toMoveProblem(check, failed.value);
    }
  }
  const keys = listKeys(context);
  return context.writes.map((write, at) => ({ ...write, id: keys[at] }));
}
