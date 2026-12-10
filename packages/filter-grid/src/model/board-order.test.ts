import { describe, expect, test } from "bun:test";

import {
  createBoardStore,
  getLaneQueries,
  isBoardOrderFixed,
  type BoardStore,
} from "./board.ts";
import {
  ALL_FEATURES,
  type DataSource,
  type MoveIntent,
} from "./data-source.ts";
import type { BaseGridDef, GridRow } from "./grid-def.ts";
import { settle, TEST_DEF } from "./grid-def.fixture.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createMoveQueue, reorderHeldRow } from "./row-move.ts";
import { createRowStore } from "./row-store.ts";

const DEF: BaseGridDef = {
  ...TEST_DEF,
  reorderField: "rank",
  fields: TEST_DEF.fields.map((field) =>
    field.key === "id" ? { ...field, type: "text" } : field,
  ),
};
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
  const queries = getLaneQueries(DEF, BASE, source);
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

describe("manual order in lanes", () => {
  test("lanes read in manual order whatever the grid's sort", () => {
    const sorted = {
      ...BASE,
      sort: [{ field: "total", direction: "asc" as const }],
    };
    const queries = getLaneQueries(DEF, sorted, {
      capabilities: listGridCapabilities(DEF),
      features: ALL_FEATURES,
    });
    expect(queries?.get("open")?.sort).toEqual([
      { field: "rank", direction: "asc" },
    ]);
  });

  test("a def with no reorder field keeps the default sort on a server grid", () => {
    const queries = getLaneQueries(TEST_DEF, BASE, {
      capabilities: listGridCapabilities(TEST_DEF),
      features: ALL_FEATURES,
    });
    expect(queries?.get("open")?.sort).toEqual(TEST_DEF.defaultSort);
  });

  test("the board's order is fixed exactly when its lanes read in the manual order", () => {
    const source = {
      capabilities: listGridCapabilities(DEF),
      features: ALL_FEATURES,
    };
    const sorted = {
      ...BASE,
      sort: [{ field: "total", direction: "asc" as const }],
    };
    expect(isBoardOrderFixed(DEF, sorted, source)).toBe(true);
    expect(
      isBoardOrderFixed(TEST_DEF, BASE, {
        capabilities: listGridCapabilities(TEST_DEF),
        features: ALL_FEATURES,
      }),
    ).toBe(false);
    expect(
      isBoardOrderFixed(DEF, BASE, {
        ...source,
        features: { ...ALL_FEATURES, getLanes: false },
      }),
    ).toBe(false);
  });

  test("a board in manual order is reorderable, one in another order is not", async () => {
    const board = await openBoard(createMemoryDataSource(DEF, ROWS));
    expect(board.reorderable).toBe(true);
    const plain = createBoardStore(
      TEST_DEF,
      createMemoryDataSource(TEST_DEF, ROWS),
      getLaneQueries(TEST_DEF, BASE, {
        capabilities: listGridCapabilities(DEF),
        features: ALL_FEATURES,
      }) ?? new Map(),
    );
    expect(plain.reorderable).toBe(false);
  });

  test("a move within a lane is written and read back in its new place", async () => {
    const source = createMemoryDataSource(DEF, ROWS);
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
    const source = createMemoryDataSource(DEF, ROWS);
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

  test("a memory grid whose keys are upper-case UUIDs takes the moves the SQL source takes", async () => {
    const def: BaseGridDef = { ...TEST_DEF, reorderField: "rank" };
    const uuid = (n: number) => `018F4B5E-0000-7000-8000-00000000000${n}`;
    const source = createMemoryDataSource(def, [
      { id: uuid(1), status: "open", rank: 1 },
      { id: uuid(2), status: "open", rank: 2 },
      { id: uuid(3), status: "done", rank: 3 },
    ]);
    const board = createBoardStore(
      def,
      source,
      getLaneQueries(def, defaultQuery(def), source) ?? new Map(),
      [["open", "done"]],
    );
    board.subscribe(() => undefined);
    await settle();
    await board.move({
      id: uuid(2),
      from: "open",
      to: "open",
      index: 0,
      after: null,
      before: uuid(1),
    });
    const moved = await board.move({
      id: uuid(1),
      from: "open",
      to: "done",
      index: 0,
      after: null,
      before: uuid(3),
    });
    expect(moved.status).toBe("done");
    const wire = (n: number) => uuid(n).toLowerCase();
    expect(listLaneIds(board)).toEqual({
      open: [wire(2)],
      done: [wire(1), wire(3)],
    });
  });

  test("a move next to a row that is gone is a move conflict and leaves the lane as it was", async () => {
    const source = createMemoryDataSource(DEF, ROWS);
    const board = await openBoard(source);
    await expect(
      board.move({
        id: "a",
        from: "open",
        to: "done",
        index: 0,
        after: "gone",
        before: null,
      }),
    ).rejects.toMatchObject({ code: "move_conflict" });
    expect((await reopen(source)).open).toContain("a");
  });

  test("a move refused because the rows changed under it reads both lanes again", async () => {
    const memory = createMemoryDataSource(DEF, ROWS);
    const source: DataSource = {
      ...memory,
      moveRow: async ({ key, writes: [moved] }) => {
        await memory.moveRow({
          key,
          lane: "done",
          after: null,
          before: null,
          writes: [
            {
              id: moved.id,
              expected: moved.expected,
              rank: moved.expected,
              lane: "done",
            },
          ],
        });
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

  test("a spread keeps the window's new ranks in the lane, so the next move expects them", async () => {
    const tied: GridRow[] = ["a", "b", "c", "d"].map((id) => ({
      id,
      status: "open",
      rank: 1,
    }));
    const source = createMemoryDataSource(DEF, tied);
    const board = await openBoard(source);
    await board.move({
      id: "d",
      from: "open",
      to: "open",
      index: 1,
      after: "a",
      before: "b",
    });
    const ranks = board
      .getState()
      .lanes.get("open")
      ?.rows.map((row) => [row.id, row.rank]);
    expect(ranks).toEqual([
      ["a", 1.4],
      ["d", 1.8],
      ["b", 2.2],
      ["c", 2.6],
    ]);
    await board.move({
      id: "c",
      from: "open",
      to: "open",
      index: 0,
      after: null,
      before: "a",
    });
    expect(listLaneIds(board).open).toEqual(["c", "a", "d", "b"]);
    expect((await reopen(source)).open).toEqual(["c", "a", "d", "b"]);
  });

  test("a move into an empty lane changes only the lane", async () => {
    const source = createMemoryDataSource(
      DEF,
      ROWS.filter((row) => row.status === "open"),
    );
    const board = await openBoard(source);
    await board.move({ id: "a", from: "open", to: "done", index: 0 });
    expect(await reopen(source)).toEqual({ open: ["b", "c"], done: ["a"] });
  });
});

function recordMoves(source: DataSource): {
  source: DataSource;
  intents: MoveIntent[];
} {
  const intents: MoveIntent[] = [];
  return {
    intents,
    source: {
      ...source,
      moveRow: (intent) => {
        intents.push(intent);
        return source.moveRow(intent);
      },
    },
  };
}

describe("a move reports its intent in one call", () => {
  test("a drag to another lane names the row, its new lane, its neighbours and the planned ranks", async () => {
    const recorded = recordMoves(createMemoryDataSource(DEF, ROWS));
    const board = await openBoard(recorded.source);
    await board.move({
      id: "a",
      from: "open",
      to: "done",
      index: 1,
      after: "d",
      before: "e",
    });
    expect(recorded.intents).toEqual([
      {
        key: "a",
        lane: "done",
        after: "d",
        before: "e",
        writes: [
          { id: "a", expected: 1, rank: 4.5, lane: "done" },
          { id: "d", expected: 4, rank: 4 },
          { id: "e", expected: 5, rank: 5 },
        ],
      },
    ]);
  });

  test("a reorder within a lane carries no lane", async () => {
    const recorded = recordMoves(createMemoryDataSource(DEF, ROWS));
    const board = await openBoard(recorded.source);
    await board.move({
      id: "c",
      from: "open",
      to: "open",
      index: 0,
      after: null,
      before: "a",
    });
    expect(recorded.intents).toEqual([
      {
        key: "c",
        after: null,
        before: "a",
        writes: [
          { id: "c", expected: 3, rank: 0 },
          { id: "a", expected: 1, rank: 1 },
        ],
      },
    ]);
  });

  test("a table row-rail drag names the row, its neighbours and the planned ranks", async () => {
    const recorded = recordMoves(createMemoryDataSource(DEF, ROWS));
    const manual = {
      ...BASE,
      sort: [{ field: "rank", direction: "asc" as const }],
    };
    const query = createQueryStore(DEF, recorded.source.capabilities, manual);
    const rows = createRowStore(query, recorded.source, 50);
    rows.subscribe(() => undefined);
    await settle();
    await reorderHeldRow(DEF, recorded.source, rows, createMoveQueue(), {
      id: "e",
      index: 1,
      after: "a",
      before: "b",
    });
    expect(recorded.intents).toEqual([
      {
        key: "e",
        after: "a",
        before: "b",
        writes: [
          { id: "e", expected: 5, rank: 1.5 },
          { id: "a", expected: 1, rank: 1 },
          { id: "b", expected: 2, rank: 2 },
        ],
      },
    ]);
    expect(rows.getState().rows.map((row) => row.id)).toEqual([
      "a",
      "e",
      "b",
      "c",
      "d",
    ]);
  });
});
