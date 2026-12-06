import { describe, expect, test } from "bun:test";

import { createBoardStore, getLaneQueries, type BoardStore } from "./board.ts";
import { ALL_FEATURES, type DataSource } from "./data-source.ts";
import type { GridRow } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import { createTestSource, settle, TEST_DEF } from "./grid-def.fixture.ts";
import { SourceError } from "./problems.ts";
import { defaultQuery } from "./query-actions.ts";
import { listGridCapabilities } from "./capabilities.ts";

const CAPABILITIES = listGridCapabilities({
  ...TEST_DEF,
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
    changeLane: async ([{ id, lane = "" }]) => {
      calls.moves.push([id, lane]);
      if (lane === "open") {
        throw new SourceError("invalid_transition", {});
      }
      return [{ id, status: lane }];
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
        filters: [{ field: "status", op: "in", values: ["open"] }],
      },
    );
  });

  test("a selected facet value narrows the lanes", () => {
    expect(
      listLanes({
        ...BASE,
        filters: [{ field: "status", op: "in", values: ["done"] }],
      }),
    ).toEqual(["done"]);
  });

  test("Match any, or a lane the source cannot answer, leaves no board", () => {
    const either: QueryState = {
      ...BASE,
      combine: "or",
      filters: [
        { field: "region", op: "in", values: ["north"] },
        { field: "name", op: "contains", value: "a" },
      ],
    };
    expect(getLaneQueries(TEST_DEF, either, CAPABILITIES)).toBeNull();
    const off = {
      ...CAPABILITIES,
      allows: (query: QueryState) =>
        query.search === null &&
        query.filters.every((filter) => filter.op !== "contains"),
    };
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
  interface CountCalls {
    lanes: string[][];
    filters: QueryState["filters"][];
    counts: number;
  }

  const countSource = (calls: CountCalls, features = ALL_FEATURES) => ({
    ...createTestSource(CAPABILITIES, {
      fetchTransitions: async () => [["open", "done"]],
      fetchPage: createSource({ transitions: 0, moves: [] }).fetchPage,
      changeLane: async ([{ id, lane }]) => [{ id, status: lane ?? null }],
      fetchCount: async () => {
        calls.counts += 1;
        return { count: 0, capped: false };
      },
      fetchLaneCounts: async (query, lanes) => {
        calls.lanes.push(lanes);
        calls.filters.push(query.filters);
        return lanes.map((lane) => ({
          lane,
          count: ROWS.filter((row) => row.status === lane).length,
          capped: false,
        }));
      },
    }),
    features,
  });

  test("one grouped count answers every lane, with no count per lane, and a move between lanes recounts with that one request", async () => {
    const calls: CountCalls = { lanes: [], filters: [], counts: 0 };
    const source = countSource(calls);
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
    expect(calls.lanes).toEqual([["open", "done"]]);
    expect(calls.filters[0].some((filter) => filter.field === "status")).toBe(
      false,
    );
    expect(calls.counts).toBe(0);
    await board.move({ id: "a", from: "open", to: "done", index: 0 });
    await settle();
    expect(calls.lanes).toEqual([
      ["open", "done"],
      ["open", "done"],
    ]);
    expect(calls.counts).toBe(0);
  });

  test("are absent without a laneCounts function", async () => {
    const calls: CountCalls = { lanes: [], filters: [], counts: 0 };
    const source = countSource(calls, { ...ALL_FEATURES, laneCounts: false });
    const queries = getLaneQueries(TEST_DEF, BASE, source.capabilities);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    board.subscribe(() => undefined);
    await settle();
    expect(calls).toEqual({ lanes: [], filters: [], counts: 0 });
    expect(board.getState().lanes.get("open")?.count).toBeNull();
  });
});
