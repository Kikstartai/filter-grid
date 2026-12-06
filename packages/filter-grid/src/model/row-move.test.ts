import { describe, expect, test } from "bun:test";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { SourceError } from "./problems.ts";
import { isMoveWriteChange, normalizeRowKey } from "./move-check.ts";
import {
  listLaneWrites,
  normalizeMoveId,
  normalizeRowMove,
} from "./row-move.ts";

const A = "018F4B5E-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const BY_NUMBER = { ...TEST_DEF, key: "number" };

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

describe("row moves", () => {
  test("a key takes the spelling Postgres prints", () => {
    expect(normalizeRowKey(TEST_DEF, A)).toBe(A.toLowerCase());
    expect(normalizeRowKey(BY_NUMBER, "007")).toBe("7");
  });

  test("a move's ids are normalized and its anchor kept on its side", () => {
    expect(
      normalizeRowMove(TEST_DEF, { id: A, index: 0, after: null, before: B }),
    ).toEqual({ id: A.toLowerCase(), index: 0, after: null, before: B });
  });

  test("a move is refused for no anchor, then a moved row that is no key, then an anchor that is none", () => {
    expect(
      refusalOf(() =>
        normalizeRowMove(TEST_DEF, {
          id: A,
          index: 0,
          after: A.toLowerCase(),
          before: null,
        }),
      ),
    ).toEqual({ code: "invalid_value", params: { field: "id" } });
    expect(
      refusalOf(() =>
        normalizeRowMove(TEST_DEF, {
          id: "x",
          index: 0,
          after: "y",
          before: null,
        }),
      ),
    ).toEqual({ code: "unknown_row", params: { id: "x" } });
    expect(
      refusalOf(() =>
        normalizeRowMove(TEST_DEF, {
          id: A,
          index: 0,
          after: "y",
          before: null,
        }),
      ),
    ).toEqual({ code: "move_conflict", params: {} });
    expect(refusalOf(() => normalizeMoveId(TEST_DEF, "x"))).toEqual({
      code: "unknown_row",
      params: { id: "x" },
    });
  });
});

describe("lane writes", () => {
  test("a lane change checks the rank it read and keeps it, and a write that only checks changes nothing", () => {
    const RANKED = { ...TEST_DEF, reorderField: "rank" };
    const [write] = listLaneWrites(RANKED, { id: A, rank: 7 }, "done");
    expect(write).toEqual({ id: A, expected: 7, rank: 7, lane: "done" });
    expect(listLaneWrites(TEST_DEF, { id: A }, "done")).toEqual([
      { id: A, expected: null, rank: null, lane: "done" },
    ]);
    expect(isMoveWriteChange(write)).toBe(true);
    expect(isMoveWriteChange({ id: A, expected: 7, rank: 7 })).toBe(false);
    expect(isMoveWriteChange({ id: A, expected: 7, rank: 8 })).toBe(true);
  });
});
