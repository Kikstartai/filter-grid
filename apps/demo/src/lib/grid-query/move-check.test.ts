import { describe, expect, test } from "bun:test";

import { MOVE_WRITES_MAX, SourceError } from "@kikstart/filter-grid";

import { TEST_DEF } from "../grid-sql/sql-def.fixture";
import { normalizeCellEdits } from "./edit-check";
import { normalizeMoveWrites } from "./move-check";

const A = "018F4B5E-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const RANKED = { ...TEST_DEF, reorderField: "rank" };

function refusal(given: unknown, def = RANKED) {
  try {
    normalizeMoveWrites(def, given);
  } catch (error) {
    if (error instanceof SourceError) {
      return { code: error.code, params: error.params };
    }
    throw error;
  }
  throw new Error("no refusal");
}

describe("a move's list checks", () => {
  test("a list that holds every list check comes back in order with its keys in their one spelling", () => {
    expect(
      normalizeMoveWrites(RANKED, [
        { id: A, expected: 1, rank: 3, lane: "done" },
        { id: B, expected: 2, rank: 2 },
      ]),
    ).toEqual([
      { id: A.toLowerCase(), expected: 1, rank: 3, lane: "done" },
      { id: B, expected: 2, rank: 2 },
    ]);
  });

  test("a list is refused for its shape, its length, a rank that does not print back from a double or a text the database cannot hold", () => {
    const writes = { code: "invalid_value", params: { field: "writes" } };
    expect(refusal(null)).toEqual(writes);
    expect(refusal([])).toEqual(writes);
    expect(refusal([{ id: A, expected: "1", rank: 2 }])).toEqual(writes);
    expect(refusal([{ id: A, expected: 1, rank: 0.1 + 0.2 }])).toEqual(writes);
    expect(refusal([{ id: A, expected: 1, rank: 1e-320 }])).toEqual(writes);
    expect(refusal([{ id: A, expected: 1, rank: null }])).toEqual(writes);
    expect(refusal([{ id: `${A}\u0000`, expected: 1, rank: 2 }])).toEqual(
      writes,
    );
    const long = Array.from({ length: MOVE_WRITES_MAX + 1 }, (_, at) => ({
      id: String(at),
      expected: at,
      rank: at,
    }));
    expect(refusal(long)).toEqual(writes);
  });

  test("a list is refused for a lane with no lane field, a moved row that is no key, another that is none, a repeated row and a move no plan makes, in that order", () => {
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
      ]),
    ).toEqual({ code: "unknown_row", params: { id: "x" } });
    expect(
      refusal([
        { id: A, expected: 1, rank: 2 },
        { id: "y", expected: 1, rank: 1 },
      ]),
    ).toEqual({ code: "move_conflict", params: {} });
    expect(
      refusal([
        { id: A, expected: 1, rank: 2 },
        { id: A.toLowerCase(), expected: 1, rank: 2 },
      ]),
    ).toEqual({ code: "invalid_value", params: { field: "id" } });
    expect(
      refusal([
        { id: A, expected: 1, rank: 4.5 },
        { id: B, expected: 8, rank: 4.6 },
      ]),
    ).toEqual({ code: "invalid_value", params: { field: "writes" } });
  });
});

describe("a save's list checks", () => {
  test("a save comes back with its keys in their one spelling, and is refused whole past the limit", () => {
    expect(
      normalizeCellEdits(
        TEST_DEF,
        [{ id: A, field: "name", value: "a", expected: "b" }],
        { editLimit: 1 },
      ),
    ).toEqual([
      { id: A.toLowerCase(), field: "name", value: "a", expected: "b" },
    ]);
    expect(() =>
      normalizeCellEdits(
        TEST_DEF,
        [
          { id: A, field: "name", value: "a", expected: "b" },
          { id: B, field: "name", value: "a", expected: "b" },
        ],
        { editLimit: 1 },
      ),
    ).toThrow(SourceError);
  });
});
