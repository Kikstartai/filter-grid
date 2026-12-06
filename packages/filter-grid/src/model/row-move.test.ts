import { describe, expect, test } from "bun:test";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { SourceError } from "./problems.ts";
import {
  isMoveWriteChange,
  listLaneWrites,
  normalizeMoveId,
  normalizeMoveWrites,
  normalizeRowKey,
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

describe("write lists", () => {
  const RANKED = { ...TEST_DEF, reorderField: "rank" };

  test("a write list keeps its order and takes the keys' printed spelling", () => {
    expect(
      normalizeMoveWrites(TEST_DEF, [
        { id: A, expected: 1, rank: 2, lane: "done" },
        { id: B, expected: null, rank: null },
      ]),
    ).toEqual([
      { id: A.toLowerCase(), expected: 1, rank: 2, lane: "done" },
      { id: B, expected: null, rank: null },
    ]);
  });

  test("a write list is refused for its shape, a repeated row, a lane with no lane field, a moved row that is no key and another row that is none", () => {
    const refusal = (def: typeof TEST_DEF, given: unknown) =>
      refusalOf(() => normalizeMoveWrites(def, given));
    expect(refusal(TEST_DEF, [])).toEqual({
      code: "invalid_value",
      params: { field: "writes" },
    });
    expect(refusal(TEST_DEF, [{ id: A, expected: "1", rank: 2 }])).toEqual({
      code: "invalid_value",
      params: { field: "writes" },
    });
    expect(
      refusal(TEST_DEF, [
        { id: A, expected: 1, rank: 2 },
        { id: A.toLowerCase(), expected: 1, rank: 2 },
      ]),
    ).toEqual({ code: "invalid_value", params: { field: "id" } });
    expect(
      refusal({ ...TEST_DEF, laneField: undefined }, [
        { id: A, expected: 1, rank: 1, lane: "done" },
      ]),
    ).toEqual({ code: "invalid_value", params: { field: "lane" } });
    expect(refusal(TEST_DEF, [{ id: "x", expected: 1, rank: 2 }])).toEqual({
      code: "unknown_row",
      params: { id: "x" },
    });
    expect(
      refusal(TEST_DEF, [
        { id: A, expected: 1, rank: 2 },
        { id: "y", expected: 1, rank: 1 },
      ]),
    ).toEqual({ code: "move_conflict", params: {} });
  });

  test("a lane change checks the rank it read and keeps it, and a write that only checks changes nothing", () => {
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
