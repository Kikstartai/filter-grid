import { describe, expect, test } from "bun:test";

import { createBoardStore, getLaneQueries, type BoardStore } from "./board.ts";
import type { DataSource } from "./data-source.ts";
import {
  listGridIndexes,
  type BaseGridDef,
  type GridRow,
  type IndexedGridDef,
} from "./grid-def.ts";
import { settle, TEST_DEF, TEST_INDEXES } from "./grid-def.fixture.ts";
import { listGridCapabilities } from "./indexes.ts";
import { createMemorySource } from "./memory-source.ts";
import { defaultQuery } from "./query-actions.ts";

const DEF: BaseGridDef = { ...TEST_DEF, reorderField: "rank" };
const INDEXED: IndexedGridDef = { ...DEF, indexes: TEST_INDEXES };
const BASE = defaultQuery(DEF);

const ROWS: GridRow[] = [
  { id: "a", status: "open", rank: 1 },
  { id: "b", status: "open", rank: 2 },
  { id: "c", status: "open", rank: 3 },
  { id: "d", status: "done", rank: 4 },
  { id: "e", status: "done", rank: 5 },
];

function listLaneIds(board: BoardStore): Record<string, string[]> {
  return Object.fromEntries(
    [...board.getState().lanes].map(([lane, state]) => [
      lane,
      state.rows.map((row) => String(row.id)),
    ]),
  );
}

async function openBoard(source: DataSource): Promise<BoardStore> {
  const queries = getLaneQueries(DEF, BASE, source.capabilities);
  const board = createBoardStore(DEF, source, queries ?? new Map(), [
    ["open", "done"],
    ["done", "open"],
  ]);
  board.subscribe(() => undefined);
  await settle();
  return board;
}

async function reopen(source: DataSource): Promise<Record<string, string[]>> {
  return listLaneIds(await openBoard(source));
}

describe("the lane order index", () => {
  test("a def with a lane and a reorder field implies the lane's order index", () => {
    expect(listGridIndexes(INDEXED)).toContainEqual({
      filter: ["status"],
      sort: ["rank"],
    });
  });

  test("a declared lane order index is not repeated", () => {
    const declared: IndexedGridDef = {
      ...INDEXED,
      indexes: [...TEST_INDEXES, { filter: ["status"], sort: ["rank"] }],
    };
    const lane = listGridIndexes(declared).filter(
      (index) =>
        "filter" in index &&
        index.filter.join() === "status" &&
        index.sort.join() === "rank",
    );
    expect(lane).toHaveLength(1);
  });

  test("a def with no reorder field implies nothing", () => {
    expect(listGridIndexes({ ...TEST_DEF, indexes: TEST_INDEXES })).toEqual(
      TEST_INDEXES,
    );
  });
});

describe("manual order in lanes", () => {
  test("lanes read in manual order whatever the grid's sort, from the implied index", () => {
    const sorted = {
      ...BASE,
      sort: [{ field: "total", direction: "asc" as const }],
    };
    const queries = getLaneQueries(DEF, sorted, listGridCapabilities(INDEXED));
    expect(queries?.get("open")?.sort).toEqual([
      { field: "rank", direction: "asc" },
    ]);
  });

  test("a def with no reorder field keeps the default sort on a server grid", () => {
    const queries = getLaneQueries(
      TEST_DEF,
      BASE,
      listGridCapabilities({ ...TEST_DEF, indexes: TEST_INDEXES }),
    );
    expect(queries?.get("open")?.sort).toEqual(TEST_DEF.defaultSort);
  });

  test("a board in manual order is reorderable, one in another order is not", async () => {
    const board = await openBoard(createMemorySource(DEF, ROWS));
    expect(board.reorderable).toBe(true);
    const plain = createBoardStore(
      TEST_DEF,
      createMemorySource(TEST_DEF, ROWS),
      getLaneQueries(TEST_DEF, BASE, listGridCapabilities(INDEXED)) ??
        new Map(),
    );
    expect(plain.reorderable).toBe(false);
  });

  test("a move within a lane is written and read back in its new place", async () => {
    const source = createMemorySource(DEF, ROWS);
    const board = await openBoard(source);
    await board.move({
      id: "c",
      from: "open",
      to: "open",
      index: 0,
      after: null,
      before: "a",
    });
    expect(listLaneIds(board).open).toEqual(["c", "a", "b"]);
    expect((await reopen(source)).open).toEqual(["c", "a", "b"]);
  });

  test("a move across lanes sets the lane and the place in one write", async () => {
    const source = createMemorySource(DEF, ROWS);
    const board = await openBoard(source);
    const moved = await board.move({
      id: "b",
      from: "open",
      to: "done",
      index: 1,
      after: "d",
      before: "e",
    });
    expect(moved.status).toBe("done");
    expect(listLaneIds(board)).toEqual({
      open: ["a", "c"],
      done: ["d", "b", "e"],
    });
    expect(await reopen(source)).toEqual({
      open: ["a", "c"],
      done: ["d", "b", "e"],
    });
  });

  test("a move next to a row that is gone is refused and leaves the lane as it was", async () => {
    const source = createMemorySource(DEF, ROWS);
    await expect(
      source.reorderRow({
        id: "a",
        index: 0,
        after: "gone",
        before: null,
        lane: "done",
      }),
    ).rejects.toMatchObject({ code: "unknown_row" });
    expect((await reopen(source)).open).toContain("a");
  });

  test("a move whose place fails after its lane landed reads both lanes again", async () => {
    const memory = createMemorySource(DEF, ROWS);
    const source: DataSource = {
      ...memory,
      reorderRow: async (move) => {
        await memory.changeLane(move.id, move.lane ?? "open");
        throw new Error("move_conflict");
      },
    };
    const board = await openBoard(source);
    await expect(
      board.move({
        id: "a",
        from: "open",
        to: "done",
        index: 0,
        after: "d",
        before: "e",
      }),
    ).rejects.toThrow("move_conflict");
    await settle();
    expect(listLaneIds(board).open).not.toContain("a");
    expect(listLaneIds(board).done).toContain("a");
  });

  test("a move into an empty lane changes only the lane", async () => {
    const source = createMemorySource(
      DEF,
      ROWS.filter((row) => row.status === "open"),
    );
    const board = await openBoard(source);
    await board.move({ id: "a", from: "open", to: "done", index: 0 });
    expect(await reopen(source)).toEqual({ open: ["b", "c"], done: ["a"] });
  });
});
