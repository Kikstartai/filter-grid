import {
  getReorderField,
  isMoveKey,
  MOVE_WRITES_MAX,
  normalizeRowKey,
  ORDER_DIGITS,
  SourceError,
  type BaseGridDef,
  type MoveWrite,
} from "@kikstart/filter-grid";

// A rank this close to zero or this large stays a normal double, so its 15 significant digits print back exactly from the database.
export const RANK_MAGNITUDE_MIN = 1e-307;
export const RANK_MAGNITUDE_MAX = 1e308;

export type MoveTest =
  | "list"
  | "lane_field"
  | "first_key"
  | "keys"
  | "repeated"
  | "plan"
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

// A move is refused by the first check that fails, in this order, as the memory source refuses it: the list's shape and keys and whether it is one planned move, then, with the named rows locked in key order, the moved row, every row's expected rank and every lane step.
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
    test: "plan",
    phase: "list",
    code: "invalid_value",
    params: { field: "writes" },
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

const NUL = "\u0000";

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// Postgres's jsonb holds no NUL and no lone surrogate, so a request holding either never reaches the database and is refused before it is sent.
function isRequestText(value: unknown): boolean {
  if (typeof value === "string") {
    return !value.includes(NUL) && !LONE_SURROGATE.test(value);
  }
  if (Array.isArray(value)) {
    return value.every(isRequestText);
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).every(
      ([key, item]) => isRequestText(key) && isRequestText(item),
    );
  }
  return true;
}

// A request is read as JSON, the form the database receives it in.
export function readRequest(given: unknown): unknown {
  return isRequestText(given)
    ? JSON.parse(JSON.stringify(given ?? null))
    : null;
}

function toMoveProblem(check: MoveCheck, value: string): SourceError {
  return new SourceError(check.code, {
    ...check.params,
    ...(check.param === null ? {} : { [check.param]: value }),
  });
}

function isPlannedRank(rank: number): boolean {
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

function isRank(value: unknown): value is number | null {
  return value === null || typeof value === "number";
}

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

function listSpread(writes: MoveWrite[]): MoveWrite[] {
  return writes
    .slice(1)
    .filter((write) => write.rank !== null && write.rank !== write.expected);
}

// A list is one planned move: only the moved row takes a lane, and the other rows it re-ranks lie, with the moved row's new rank, in one window of two units above a whole number and keep their order, as core's spread places them; a row with no rank is placed at 0, as the planner reads it.
function isPlannedMove(writes: MoveWrite[]): boolean {
  if (writes.slice(1).some((write) => write.lane !== undefined)) {
    return false;
  }
  const spread = listSpread(writes).map((write) => ({
    placed: write.expected ?? 0,
    rank: write.rank as number,
  }));
  if (spread.length === 0) {
    return true;
  }
  const ranks = [
    ...spread.flatMap((write) => [write.placed, write.rank]),
    writes[0].rank ?? spread[0].rank,
  ];
  const low = Math.floor(Math.min(...ranks));
  if (Math.max(...ranks) >= low + 2) {
    return false;
  }
  return spread.every((write) =>
    spread.every(
      (other) => other.placed <= write.placed || other.rank >= write.rank,
    ),
  );
}

function findListFailure(
  def: BaseGridDef,
  test: MoveTest,
  given: unknown,
): string | null {
  const writes = given as MoveWrite[];
  switch (test) {
    case "list":
      return Array.isArray(given) &&
        given.length >= 1 &&
        given.length <= MOVE_WRITES_MAX &&
        given.every((write) => isWrite(def, write))
        ? null
        : "";
    case "lane_field":
      return def.laneField === undefined &&
        writes.some((write) => write.lane !== undefined)
        ? ""
        : null;
    case "first_key":
      return isMoveKey(def, writes[0].id) ? null : writes[0].id;
    case "keys":
      return writes.every((write) => isMoveKey(def, write.id)) ? null : "";
    case "repeated": {
      const keys = writes.map((write) => normalizeRowKey(def, write.id));
      return new Set(keys).size === keys.length ? null : "";
    }
    case "plan":
      return isPlannedMove(writes) ? null : "";
    case "first_row":
    case "held":
    case "step":
      return null;
    default: {
      const unknown: never = test;
      throw new Error(`unknown move test ${String(unknown)}`);
    }
  }
}

// Every move is read first through this: refused by the first list check that fails, with each key as Postgres prints it; the rows checks run in the database.
export function normalizeMoveWrites(
  def: BaseGridDef,
  given: unknown,
): MoveWrite[] {
  const read = readRequest(given);
  for (const check of MOVE_CHECKS) {
    const failed =
      check.phase === "list" ? findListFailure(def, check.test, read) : null;
    if (failed !== null) {
      throw toMoveProblem(check, failed);
    }
  }
  return (read as MoveWrite[]).map((write) => ({
    ...write,
    id: normalizeRowKey(def, write.id),
  }));
}
