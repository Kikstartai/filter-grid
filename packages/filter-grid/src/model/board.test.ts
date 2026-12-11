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
const LANES = { capabilities: CAPABILITIES, features: ALL_FEATURES };
const BASE = defaultQuery(TEST_DEF);

const ROWS: GridRow[] = [
  { id: "a", status: "open" },
  { id: "b", status: "open" },
  { id: "c", status: "done" },
];

interface Calls {
  transitions: number;
  moves: [string, string][];
  laneRows?: string[][];
}

function createSource(calls: Calls): DataSource {
  return createTestSource(CAPABILITIES, {
    listRows: async () => {
      throw new Error("a lane read its first page alone");
    },
    getLanes: async (_query, lanes, limit, includes) => {
      if (limit > 0) {
        calls.laneRows?.push(lanes);
      }
      if (includes.includeTransitions) {
        calls.transitions += 1;
      }
      return {
        lanes: lanes.map((lane) => ({
          lane,
          rows: limit > 0 ? ROWS.filter((row) => row.status === lane) : [],
          nextCursor: null,
        })),
        ...(includes.includeTransitions
          ? { transitions: [["open", "done"]] as [string, string][] }
          : {}),
      };
    },
    moveRow: async ({ writes: [{ id, lane = "" }] }) => {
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
  return [...(getLaneQueries(TEST_DEF, query, LANES) ?? new Map()).keys()];
}

async function openBoard(source: DataSource): Promise<BoardStore> {
  const queries = getLaneQueries(TEST_DEF, BASE, source);
  const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
  board.subscribe(() => undefined);
  await settle();
  return board;
}

describe("lane queries", () => {
  test("each lane keeps the query's sort with that value alone", () => {
    const sorted: QueryState = {
      ...BASE,
      sort: [{ field: "total", direction: "asc" }],
    };
    expect(listLanes(sorted)).toEqual(["open", "done"]);
    expect(getLaneQueries(TEST_DEF, sorted, LANES)?.get("open")).toEqual({
      ...sorted,
      filters: [{ field: "status", op: "in", values: ["open"] }],
    });
  });

  test("a selected lane value narrows the lanes", () => {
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
    expect(getLaneQueries(TEST_DEF, either, LANES)).toBeNull();
    const off = {
      ...LANES,
      capabilities: {
        ...CAPABILITIES,
        allows: (query: QueryState) =>
          query.search === null &&
          query.filters.every((filter) => filter.op !== "contains"),
      },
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
      getLaneQueries(TEST_DEF, { ...BASE, search: "abc" }, LANES),
    ).not.toBeNull();
  });

  test("a source without getLanes leaves no board, rather than a request per lane", () => {
    expect(
      getLaneQueries(TEST_DEF, BASE, {
        capabilities: CAPABILITIES,
        features: { ...ALL_FEATURES, getLanes: false },
      }),
    ).toBeNull();
  });
});

describe("the board", () => {
  test("it loads every lane in one request, and the transitions once per source", async () => {
    const calls: Calls = { transitions: 0, moves: [], laneRows: [] };
    const source = createSource(calls);
    const board = await openBoard(source);
    expect(listLaneIds(board)).toEqual({ open: ["a", "b"], done: ["c"] });
    expect(calls.laneRows).toEqual([["open", "done"]]);
    expect(board.getState().transitions).toEqual([["open", "done"]]);
    board.subscribe(() => undefined);
    const second = await openBoard(source);
    expect(second.getState().transitions).toEqual([["open", "done"]]);
    expect(calls.transitions).toBe(1);
  });

  test("a refused lane read reaches the board as its problem, and its lanes ask for nothing more", async () => {
    const source = {
      ...createSource({ transitions: 0, moves: [] }),
      getLanes: async () => {
        throw new SourceError("query_timeout");
      },
    };
    const board = await openBoard(source);
    expect(board.getState().problem).toEqual({
      code: "query_timeout",
      params: {},
    });
    expect(
      [...board.getState().lanes.values()].map((lane) => lane.hasNext),
    ).toEqual([false, false]);
  });

  test("transitions given to the board replace the source's", async () => {
    const calls: Calls = { transitions: 0, moves: [] };
    const source = createSource(calls);
    const queries = getLaneQueries(TEST_DEF, BASE, source);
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

  test("moves are saved one after another, the second reading the lanes the first left", async () => {
    const calls: Calls = { transitions: 0, moves: [] };
    let open = 0;
    let most = 0;
    const plain = createSource(calls);
    const source: DataSource = {
      ...plain,
      moveRow: async (intent) => {
        open += 1;
        most = Math.max(most, open);
        await settle();
        open -= 1;
        return plain.moveRow(intent);
      },
    };
    const board = await openBoard(source);
    await Promise.all([
      board.move({ id: "a", from: "open", to: "done", index: 0 }),
      board.move({ id: "b", from: "open", to: "done", index: 0 }),
    ]);
    expect(most).toBe(1);
    expect(listLaneIds(board)).toEqual({ open: [], done: ["b", "a", "c"] });
  });

  test("a refused move leaves the lanes alone", async () => {
    const board = await openBoard(createSource({ transitions: 0, moves: [] }));
    const before = board.getState();
    const refused = board.move({ id: "c", from: "done", to: "open", index: 0 });
    await expect(refused).rejects.toThrow();
    expect(board.getState()).toBe(before);
  });

  test("a move refused as stale reads both its lanes again in one request", async () => {
    const calls: Calls = { transitions: 0, moves: [], laneRows: [] };
    const source = {
      ...createSource(calls),
      moveRow: async () => {
        throw new SourceError("move_conflict");
      },
    };
    const board = await openBoard(source);
    const refused = board.move({ id: "a", from: "open", to: "done", index: 0 });
    await expect(refused).rejects.toThrow();
    await settle();
    expect(calls.laneRows).toEqual([
      ["open", "done"],
      ["open", "done"],
    ]);
    expect(listLaneIds(board)).toEqual({ open: ["a", "b"], done: ["c"] });
  });

  test("load more pages one lane on from the cursor its first page carried", async () => {
    const pages: (string | null)[] = [];
    const source = createTestSource(CAPABILITIES, {
      getLanes: async (_query, lanes) => ({
        lanes: lanes.map((lane) => ({
          lane,
          rows: ROWS.filter((row) => row.status === lane).slice(0, 1),
          nextCursor: lane === "open" ? "after-a" : null,
        })),
      }),
      listRows: async (query) => {
        pages.push(query.cursor);
        return { rows: [ROWS[1]], nextCursor: null };
      },
    });
    const board = await openBoard(source);
    board.loadMore("done");
    board.loadMore("open");
    await settle();
    expect(pages).toEqual(["after-a"]);
    expect(listLaneIds(board)).toEqual({ open: ["a", "b"], done: ["c"] });
  });
});

describe("lane counts", () => {
  interface CountCalls {
    lanes: string[][];
    filters: QueryState["filters"][];
    counts: number;
  }

  const countSource = (calls: CountCalls) => {
    const plain = createSource({ transitions: 0, moves: [] });
    return createTestSource(CAPABILITIES, {
      getLanes: async (query, lanes, limit, includes, signal) => {
        const answered = await plain.getLanes(
          query,
          lanes,
          limit,
          includes,
          signal,
        );
        if (!includes.includeCounts) {
          return answered;
        }
        calls.lanes.push(lanes);
        calls.filters.push(query.filters);
        return {
          ...answered,
          lanes: answered.lanes.map((lane) => ({
            ...lane,
            count: ROWS.filter((row) => row.status === lane.lane).length,
          })),
        };
      },
      moveRow: async ({ writes: [{ id, lane }] }) => [
        { id, status: lane ?? null },
      ],
      getSummary: async () => {
        calls.counts += 1;
        return { count: 0 };
      },
    });
  };

  test("one grouped count answers every lane, with no count per lane, and a move between lanes recounts with that one request", async () => {
    const calls: CountCalls = { lanes: [], filters: [], counts: 0 };
    const source = countSource(calls);
    const queries = getLaneQueries(TEST_DEF, BASE, source);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    board.subscribe(() => undefined);
    await settle();
    const counts = () =>
      Object.fromEntries(
        [...board.getState().lanes].map(([lane, state]) => [lane, state.count]),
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

  interface PendingCount {
    signal: AbortSignal;
    answer: (count: number) => void;
  }

  const recountSource = (pending: PendingCount[]) => {
    const plain = createSource({ transitions: 0, moves: [] });
    return createTestSource(CAPABILITIES, {
      getLanes: async (query, lanes, limit, includes, signal) => {
        const answered = await plain.getLanes(
          query,
          lanes,
          limit,
          includes,
          signal,
        );
        const count = await new Promise<number>((resolve) => {
          if (limit > 0) {
            resolve(1);
            return;
          }
          pending.push({ signal, answer: resolve });
        });
        return {
          ...answered,
          lanes: answered.lanes.map((lane) => ({ ...lane, count })),
        };
      },
      moveRow: async ({ key, lane }) => [{ id: key, status: lane ?? null }],
    });
  };

  const readCounts = (board: BoardStore) =>
    [...board.getState().lanes.values()].map((state) => state.count);

  test("only the latest recount writes the lane counts, and a superseded one is aborted", async () => {
    const pending: PendingCount[] = [];
    const source = recountSource(pending);
    const queries = getLaneQueries(TEST_DEF, BASE, source);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    board.subscribe(() => undefined);
    await settle();
    await board.move({ id: "a", from: "open", to: "done", index: 0 });
    await board.move({ id: "b", from: "open", to: "done", index: 0 });
    await settle();
    expect(pending).toHaveLength(2);
    expect(pending[0].signal.aborted).toBe(true);
    pending[1].answer(7);
    await settle();
    pending[0].answer(3);
    await settle();
    expect(readCounts(board)).toEqual([7, 7]);
  });

  test("a recount that answers after the board stopped writes nothing", async () => {
    const pending: PendingCount[] = [];
    const source = recountSource(pending);
    const queries = getLaneQueries(TEST_DEF, BASE, source);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    const stop = board.subscribe(() => undefined);
    await settle();
    await board.move({ id: "a", from: "open", to: "done", index: 0 });
    await settle();
    expect(pending).toHaveLength(1);
    stop();
    await settle();
    expect(pending[0].signal.aborted).toBe(true);
    pending[0].answer(9);
    await settle();
    expect(readCounts(board)).toEqual([1, 1]);
  });

  test("a recount the board stopped mid-way is read again when the board starts again", async () => {
    const pending: PendingCount[] = [];
    const source = recountSource(pending);
    const queries = getLaneQueries(TEST_DEF, BASE, source);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    const stop = board.subscribe(() => undefined);
    await settle();
    await board.move({ id: "a", from: "open", to: "done", index: 0 });
    await settle();
    stop();
    await settle();
    board.subscribe(() => undefined);
    await settle();
    expect(pending).toHaveLength(2);
    pending[1].answer(4);
    await settle();
    expect(readCounts(board)).toEqual([4, 4]);
  });

  test("an in-lane reorder while a counting lane read is in flight still brings the lane counts", async () => {
    const plain = createSource({ transitions: 0, moves: [] });
    const gates: (() => void)[] = [];
    let counted = 0;
    const source = createTestSource(CAPABILITIES, {
      getLanes: async (query, lanes, limit, includes, signal) => {
        const count = includes.includeCounts ? (counted += 1) : undefined;
        await new Promise<void>((resolve) => gates.push(resolve));
        const answered = await plain.getLanes(
          query,
          lanes,
          limit,
          includes,
          signal,
        );
        return {
          ...answered,
          lanes: answered.lanes.map((lane) => ({
            ...lane,
            count,
          })),
        };
      },
      moveRow: async ({ key, lane }) => [{ id: key, status: lane ?? "open" }],
    });
    const queries = getLaneQueries(TEST_DEF, BASE, source);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    board.subscribe(() => undefined);
    await settle();
    gates.shift()?.();
    await settle();
    board.reload();
    await settle();
    expect(gates).toHaveLength(1);
    const moved = board.move({ id: "a", from: "open", to: "open", index: 1 });
    await settle();
    while (gates.length > 0) {
      gates.shift()?.();
      await settle();
    }
    await moved.catch(() => undefined);
    await settle();
    expect(counted).toBeGreaterThan(1);
    expect(readCounts(board)).toEqual([counted, counted]);
  });

  test("a reload's counts supersede a recount still in flight", async () => {
    const pending: PendingCount[] = [];
    const source = recountSource(pending);
    const queries = getLaneQueries(TEST_DEF, BASE, source);
    const board = createBoardStore(TEST_DEF, source, queries ?? new Map());
    board.subscribe(() => undefined);
    await settle();
    await board.move({ id: "a", from: "open", to: "done", index: 0 });
    await settle();
    expect(pending).toHaveLength(1);
    board.reload();
    await settle();
    expect(pending[0].signal.aborted).toBe(true);
    pending[0].answer(3);
    await settle();
    expect(readCounts(board)).toEqual([1, 1]);
  });
});
