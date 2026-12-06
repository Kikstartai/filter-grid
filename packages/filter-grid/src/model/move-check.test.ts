import { describe, expect, test } from "bun:test";

import { TEST_DEF } from "./grid-def.fixture.ts";
import {
  evaluateMoveChecks,
  isPlannedMove,
  isPlannedRank,
  MOVE_WRITES_MAX,
  normalizeRowKey,
  resolveMoveKeyType,
} from "./move-check.ts";
import { SourceError } from "./problems.ts";

const A = "018F4B5E-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const C = "018f4b5e-0000-7000-8000-000000000003";
const RANKED = { ...TEST_DEF, reorderField: "rank" };
const ROWS = new Map(
  [
    { id: A.toLowerCase(), rank: 1, status: "open" },
    { id: B, rank: 2, status: "done" },
  ].map((row) => [row.id, row]),
);
const OPEN_TO_DONE: [string, string][] = [["open", "done"]];

function refusalOf(run: () => unknown): { code: string; params: unknown } {
  try {
    run();
  } catch (error) {
    if (error instanceof SourceError) {
      return { code: error.code, params: error.params };
    }
    throw error;
  }
  throw new Error("no refusal");
}

function refusal(given: unknown, def = RANKED) {
  return refusalOf(() => evaluateMoveChecks(def, given, ROWS, OPEN_TO_DONE));
}

describe("move checks", () => {
  test("a key takes the spelling Postgres prints", () => {
    expect(normalizeRowKey(TEST_DEF, A)).toBe(A.toLowerCase());
    expect(normalizeRowKey({ ...TEST_DEF, key: "number" }, "007")).toBe("7");
  });

  test("a list that holds every check comes back in order with its keys as Postgres prints them", () => {
    expect(
      evaluateMoveChecks(
        RANKED,
        [
          { id: A, expected: 1, rank: 3, lane: "done" },
          { id: B, expected: 2, rank: 2 },
        ],
        ROWS,
        OPEN_TO_DONE,
      ),
    ).toEqual([
      { id: A.toLowerCase(), expected: 1, rank: 3, lane: "done" },
      { id: B, expected: 2, rank: 2 },
    ]);
  });

  test("a list is refused for its shape, its length or a rank that does not print back from a double", () => {
    const writes = { code: "invalid_value", params: { field: "writes" } };
    expect(refusal(null)).toEqual(writes);
    expect(refusal([])).toEqual(writes);
    expect(refusal([{ id: A, expected: "1", rank: 2 }])).toEqual(writes);
    expect(refusal([{ id: A, expected: 1, rank: 2, lane: null }])).toEqual(
      writes,
    );
    expect(refusal([{ id: A, expected: 1, rank: 0.1 + 0.2 }])).toEqual(writes);
    expect(refusal([{ id: A, expected: 1, rank: 1e-320 }])).toEqual(writes);
    expect(refusal([{ id: A, expected: 1, rank: null }])).toEqual(writes);
    expect(refusal([{ id: A, expected: 1, rank: Number.NaN }])).toEqual(writes);
    expect(refusal([{ id: A, expected: 0.1 + 0.2, rank: 0.1 + 0.2 }])).toEqual({
      code: "move_conflict",
      params: {},
    });
    const long = Array.from({ length: MOVE_WRITES_MAX + 1 }, (_, at) => ({
      id: String(at),
      expected: at,
      rank: at,
    }));
    expect(refusal(long)).toEqual(writes);
  });

  test("a list is refused for a lane with no lane field, a moved row that is no key, another that is none and a repeated row, in that order", () => {
    expect(
      refusal([{ id: "x", expected: 1, rank: 1, lane: "done" }], {
        ...RANKED,
        laneField: undefined,
      }),
    ).toEqual({ code: "invalid_value", params: { field: "lane" } });
    expect(
      refusal([
        { id: "x", expected: 1, rank: 2 },
        { id: A, expected: 1, rank: 2 },
        { id: A, expected: 1, rank: 2 },
      ]),
    ).toEqual({ code: "unknown_row", params: { id: "x" } });
    expect(
      refusal([
        { id: A, expected: 1, rank: 2 },
        { id: A.toLowerCase(), expected: 1, rank: 2 },
        { id: "y", expected: 1, rank: 1 },
      ]),
    ).toEqual({ code: "move_conflict", params: {} });
    expect(
      refusal([
        { id: A, expected: 1, rank: 2 },
        { id: A.toLowerCase(), expected: 1, rank: 2 },
      ]),
    ).toEqual({ code: "invalid_value", params: { field: "id" } });
  });

  test("with the rows read, the moved row comes first, then every expected rank, then every lane step", () => {
    expect(
      refusal([
        { id: C.toUpperCase(), expected: 1, rank: 2, lane: "nowhere" },
        { id: A, expected: 3, rank: 2 },
      ]),
    ).toEqual({ code: "unknown_row", params: { id: C } });
    expect(
      refusal([
        { id: A, expected: 1, rank: 2, lane: "nowhere" },
        { id: C, expected: 1, rank: 1 },
      ]),
    ).toEqual({ code: "move_conflict", params: {} });
    expect(refusal([{ id: A, expected: 9, rank: 2, lane: "nowhere" }])).toEqual(
      { code: "move_conflict", params: {} },
    );
    expect(
      refusal([
        { id: B, expected: 2, rank: 2, lane: "open" },
        { id: A, expected: 1, rank: 1 },
      ]),
    ).toEqual({ code: "transition_refused", params: { to: "open" } });
  });

  test("a planned move re-ranks, beside the moved row, only rows in one window of two units, in their order, and only the moved row takes a lane", () => {
    const moved = { id: A, expected: 9, rank: 4.5, lane: "done" };
    expect(isPlannedMove([moved])).toBe(true);
    expect(
      isPlannedMove([
        moved,
        { id: B, expected: 4, rank: 4.25 },
        { id: C, expected: 5.75, rank: 5.5 },
        { id: "d", expected: 30, rank: 30 },
      ]),
    ).toBe(true);
    expect(isPlannedMove([moved, { id: B, expected: null, rank: 0.5 }])).toBe(
      false,
    );
    expect(
      isPlannedMove([
        { ...moved, rank: 0.25 },
        { id: B, expected: null, rank: 0.5 },
      ]),
    ).toBe(true);
    expect(isPlannedMove([moved, { id: B, expected: 6, rank: 5 }])).toBe(false);
    expect(isPlannedMove([moved, { id: B, expected: 4, rank: 6 }])).toBe(false);
    expect(
      isPlannedMove([
        moved,
        { id: B, expected: 4, rank: 5 },
        { id: C, expected: 5, rank: 4.75 },
      ]),
    ).toBe(false);
    expect(
      isPlannedMove([
        moved,
        { id: B, expected: 4.5, rank: 4.75 },
        { id: C, expected: 4.5, rank: 4.25 },
      ]),
    ).toBe(true);
    expect(
      isPlannedMove([moved, { id: B, expected: 4, rank: 4, lane: "done" }]),
    ).toBe(false);
  });

  test("staying in the lane is no step, and a def with no reorder field checks no rank", () => {
    expect(
      evaluateMoveChecks(
        TEST_DEF,
        [{ id: B, expected: null, rank: null, lane: "done" }],
        ROWS,
        [],
      ),
    ).toEqual([{ id: B, expected: null, rank: null, lane: "done" }]);
  });

  test("a rank prints back from a double when it holds at most 15 significant digits", () => {
    expect(isPlannedRank(0)).toBe(true);
    expect(isPlannedRank(-2.5)).toBe(true);
    expect(isPlannedRank(1.00000000000001)).toBe(true);
    expect(isPlannedRank(1234567890123456)).toBe(false);
    expect(isPlannedRank(0.30000000000000004)).toBe(false);
    expect(isPlannedRank(1e-308)).toBe(false);
    expect(isPlannedRank(Number.MAX_VALUE)).toBe(false);
  });

  test("moves take a UUID, integer or text key and nothing else", () => {
    expect(resolveMoveKeyType(TEST_DEF)).toBe("id");
    expect(resolveMoveKeyType({ ...TEST_DEF, key: "number" })).toBe("integer");
    expect(
      refusalOf(() => resolveMoveKeyType({ ...TEST_DEF, key: "total" })),
    ).toEqual({ code: "unsupported", params: { feature: "moves" } });
  });
});
