import { describe, expect, test } from "bun:test";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
import { SourceError } from "./problems.ts";
import { isMoveWriteChange, normalizeRowKey } from "./move-check.ts";
import {
  createMoveQueue,
  isMoveCursorStale,
  isStaleAfterRefusal,
  listLaneWrites,
  normalizeMoveId,
  normalizeRowMove,
  reorderHeldRow,
} from "./row-move.ts";
import type { DataSource } from "./data-source.ts";
import type { RowStore } from "./row-store.ts";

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

describe("the cursor after a move", () => {
  test("a move that rewrote a row past those held, or ranked one above the last, leaves the cursor stale", () => {
    const RANKED = { ...TEST_DEF, reorderField: "rank" };
    const C = "018f4b5e-0000-7000-8000-000000000003";
    const held = {
      query: defaultQuery(RANKED),
      rows: [
        { id: A, rank: 1 },
        { id: B, rank: 2 },
      ],
      nextCursor: "next",
    };
    expect(isMoveCursorStale(RANKED, held, [{ id: A, rank: 2.5 }], A)).toBe(
      false,
    );
    expect(isMoveCursorStale(RANKED, held, [{ id: B, rank: 1.5 }], A)).toBe(
      false,
    );
    expect(isMoveCursorStale(RANKED, held, [{ id: B, rank: 3 }], A)).toBe(true);
    expect(isMoveCursorStale(RANKED, held, [{ id: C, rank: 2.1 }], A)).toBe(
      true,
    );
    expect(
      isMoveCursorStale(
        RANKED,
        { ...held, nextCursor: null },
        [{ id: C, rank: 2.1 }],
        A,
      ),
    ).toBe(false);
  });
});

describe("the move policy", () => {
  test("the queue runs one save at a time, and a failed one does not hold up the next", async () => {
    const queue = createMoveQueue();
    const order: string[] = [];
    const step = (name: string, fail = false) =>
      queue(async () => {
        order.push(`${name}:start`);
        await Promise.resolve();
        order.push(`${name}:end`);
        if (fail) {
          throw new Error(name);
        }
        return name;
      });
    const first = step("one", true);
    const second = step("two");
    await expect(first).rejects.toThrow("one");
    expect(await second).toBe("two");
    expect(order).toEqual(["one:start", "one:end", "two:start", "two:end"]);
  });

  test("a table move finds its row by the page's key form, whatever case its id came in", async () => {
    const removed: string[] = [];
    const rows = {
      getState: () => ({ rows: [{ id: A.toLowerCase() }] }),
      removeRow: (id: string) => removed.push(id),
      insertRow: () => undefined,
      reload: () => undefined,
      patchRows: () => undefined,
    } as unknown as RowStore;
    const source = {
      reorderRow: () => Promise.reject(new SourceError("move_conflict")),
    } as unknown as DataSource;
    await expect(
      reorderHeldRow(TEST_DEF, source, rows, createMoveQueue(), {
        id: A,
        index: 0,
        after: null,
        before: null,
      }),
    ).rejects.toThrow();
    expect(removed).toEqual([A.toLowerCase()]);
  });

  test("an ordered refusal, or any conflict, means the held rows are read again", () => {
    expect(isStaleAfterRefusal(true, new Error("x"))).toBe(true);
    expect(isStaleAfterRefusal(false, new SourceError("move_conflict"))).toBe(
      true,
    );
    expect(
      isStaleAfterRefusal(false, new SourceError("invalid_transition")),
    ).toBe(false);
  });
});
