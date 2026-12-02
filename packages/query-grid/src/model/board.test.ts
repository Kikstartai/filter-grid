import { describe, expect, test } from "bun:test";

import { createBoardStore, getLaneQueries, type BoardStore } from "./board.ts";
import type { DataSource } from "./data-source.ts";
import type { GridRow } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import {
  createTestSource,
  settle,
  TEST_DEF,
  TEST_INDEXES,
} from "./grid-def.fixture.ts";
import { SourceError } from "./problems.ts";
import { defaultQuery } from "./query-actions.ts";
import { listGridCapabilities } from "./indexes.ts";

const CAPABILITIES = listGridCapabilities({
  ...TEST_DEF,
  enforceIndexes: false,
  indexes: TEST_INDEXES,
});
const BASE = defaultQuery(TEST_DEF);

const ROWS: GridRow[] = [
  { id: "a", status: "open" },
  { id: "b", status: "open" },
  { id: "c", status: "done" },
];

interface Calls {
  transitions: number;
  moves: [string, string][];
}

function createSource(calls: Calls): DataSource {
  return createTestSource(CAPABILITIES, {
    fetchPage: async (query) => ({
      rows: ROWS.filter((row) =>
        query.filters.some(
          (filter) =>
            filter.field === "status" &&
            "values" in filter &&
            filter.values.includes(String(row.status)),
        ),
      ),
      nextCursor: null,
      hasNext: false,
    }),
    fetchTransitions: async () => {
      calls.transitions += 1;
      return [["open", "done"]];
    },
    changeLane: async (id, to) => {
      calls.moves.push([id, to]);
      if (to === "open") {
        throw new SourceError("invalid_transition", {});
      }
      return { id, status: to };
    },
  });
}

function listLaneIds(board: BoardStore): Record<string, string[]> {
  return Object.fromEntries(
    [...board.getState().lanes].map(([lane, feed]) => [
      lane,
      feed.rows.map((row) => String(row.id)),
    ]),
  );
}

function listLanes(query: QueryState): string[] {
  return [
    ...(getLaneQueries(TEST_DEF, query, CAPABILITIES) ?? new Map()).keys(),
  ];
}

async function openBoard(source: DataSource): Promise<BoardStore> {
  const queries = getLaneQueries(TEST_DEF, BASE, source.capabilities);
  const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
  board.subscribe(() => undefined);
  await settle();
  return board;
}

describe("lane queries", () => {
  test("each facet value keeps the query's sort with that value alone", () => {
    const sorted: QueryState = {
      ...BASE,
      sort: [{ field: "total", direction: "asc" }],
    };
    expect(listLanes(sorted)).toEqual(["open", "done"]);
    expect(getLaneQueries(TEST_DEF, sorted, CAPABILITIES)?.get("open")).toEqual(
      {
        ...sorted,
        filters: [{ field: "status", op: "any_of", values: ["open"] }],
      },
    );
  });

  test("a selected facet value narrows the lanes", () => {
    expect(
      listLanes({
        ...BASE,
        filters: [{ field: "status", op: "any_of", values: ["done"] }],
      }),
    ).toEqual(["done"]);
  });

  test("Match any, or a lane the source cannot answer, leaves no board", () => {
    const either: QueryState = {
      ...BASE,
      combine: "or",
      filters: [
        { field: "region", op: "any_of", values: ["north"] },
        { field: "name", op: "contains", value: "a" },
      ],
    };
    expect(getLaneQueries(TEST_DEF, either, CAPABILITIES)).toBeNull();
    const off = listGridCapabilities({
      ...TEST_DEF,
      enforceIndexes: true,
      indexes: TEST_INDEXES,
    });
    expect(
      getLaneQueries(TEST_DEF, { ...BASE, search: "abc" }, off),
    ).toBeNull();
    expect(
      getLaneQueries(
        TEST_DEF,
        {
          ...BASE,
          filters: [{ field: "name", op: "contains", value: "a" }],
        },
        off,
      ),
    ).toBeNull();
    expect(
      getLaneQueries(TEST_DEF, { ...BASE, search: "abc" }, CAPABILITIES),
    ).not.toBeNull();
  });
});

describe("the board", () => {
  test("it loads each lane, and the transitions once per source", async () => {
    const calls: Calls = { transitions: 0, moves: [] };
    const source = createSource(calls);
    const board = await openBoard(source);
    expect(listLaneIds(board)).toEqual({ open: ["a", "b"], done: ["c"] });
    expect(board.getState().transitions).toEqual([["open", "done"]]);
    board.subscribe(() => undefined);
    const second = await openBoard(source);
    expect(second.getState().transitions).toEqual([["open", "done"]]);
    expect(calls.transitions).toBe(1);
  });

  test("transitions given to the board replace the source's", async () => {
    const calls: Calls = { transitions: 0, moves: [] };
    const source = createSource(calls);
    const queries = getLaneQueries(TEST_DEF, BASE, source.capabilities);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map(), [
      ["done", "open"],
    ]);
    board.subscribe(() => undefined);
    await settle();
    expect(calls.transitions).toBe(0);
    expect(board.canMove("done", "open")).toBe(true);
    expect(board.canMove("open", "done")).toBe(false);
  });

  test("a move is allowed only along a transition", async () => {
    const board = await openBoard(createSource({ transitions: 0, moves: [] }));
    expect(board.canMove("open", "done")).toBe(true);
    expect(board.canMove("done", "open")).toBe(false);
  });

  test("a move patches the two lanes with the returned row", async () => {
    const calls: Calls = { transitions: 0, moves: [] };
    const board = await openBoard(createSource(calls));
    const updated = await board.move({
      id: "a",
      from: "open",
      to: "done",
      index: 0,
    });
    expect(updated).toEqual({ id: "a", status: "done" });
    expect(calls.moves).toEqual([["a", "done"]]);
    expect(listLaneIds(board)).toEqual({ open: ["b"], done: ["a", "c"] });
  });

  test("a refused move leaves the lanes alone", async () => {
    const board = await openBoard(createSource({ transitions: 0, moves: [] }));
    const before = board.getState();
    const refused = board.move({ id: "c", from: "done", to: "open", index: 0 });
    await expect(refused).rejects.toThrow();
    expect(board.getState()).toBe(before);
  });
});

describe("lane counts", () => {
  const countSource = (exact: boolean[], enforcesIndexes: boolean) =>
    createTestSource(
      { ...CAPABILITIES, enforcesIndexes },
      {
        fetchTransitions: async () => [["open", "done"]],
        changeLane: async (id, to) => ({ id, status: to }),
        fetchCount: async (query, wanted) => {
          exact.push(wanted);
          const lane = query.filters.find(
            (filter) => filter.field === "status",
          );
          const value = lane && "values" in lane ? lane.values[0] : null;
          const count = ROWS.filter((row) => row.status === value).length;
          return wanted
            ? { count, capped: false, source: "exact" }
            : { count, capped: false, source: "capped" };
        },
      },
    );

  test("are exact with indexes not enforced, and follow a move between lanes", async () => {
    const exact: boolean[] = [];
    const source = countSource(exact, false);
    const queries = getLaneQueries(TEST_DEF, BASE, source.capabilities);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    board.subscribe(() => undefined);
    await settle();
    const counts = () =>
      Object.fromEntries(
        [...board.getState().lanes].map(([lane, state]) => [
          lane,
          state.count?.count,
        ]),
      );
    expect(counts()).toEqual({ open: 2, done: 1 });
    expect(exact.every(Boolean)).toBe(true);
    await board.move({ id: "a", from: "open", to: "done", index: 0 });
    await settle();
    expect(exact).toHaveLength(4);
  });

  test("are capped counts with indexes enforced", async () => {
    const exact: boolean[] = [];
    const source = countSource(exact, true);
    const queries = getLaneQueries(TEST_DEF, BASE, source.capabilities);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    board.subscribe(() => undefined);
    await settle();
    expect(exact).toEqual([false, false]);
    expect(board.getState().lanes.get("open")?.count?.source).toBe("capped");
  });
});
