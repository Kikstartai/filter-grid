import { describe, expect, test } from "bun:test";

import type { GridRow } from "@kikstart/query-grid";
import { createHttpSource, type ErrorBody } from "@kikstart/query-grid/http";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { createGridHandler, type GridMoves } from "./grid-handler.ts";
import type { SqlExecutor } from "./query-runner.ts";
import { QueryRejected, type SqlQuery } from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

const ORIGIN = "http://grid.test";
const BASE_PATH = "/api/things";
const A = "018f4b5e-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const DEF: PostgresGridDef = { ...TEST_DEF, reorderField: "position" };

function createMoves(refuse = false) {
  const changes: [string, string][] = [];
  const moves: GridMoves = {
    transitions: async () => [
      ["open", "done"],
      ["done", "open"],
    ],
    change: async (id, to) => {
      if (refuse) {
        throw new QueryRejected("transition_refused", "transition_refused", {
          to,
        });
      }
      changes.push([id, to]);
      return { id, status: to };
    },
  };
  return { moves, changes };
}

function post(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

function createHandler(
  answers: GridRow[][],
  moves: GridMoves | null = createMoves().moves,
) {
  const seen: SqlQuery[] = [];
  const execute = (async (sql: SqlQuery) => {
    seen.push(sql);
    return answers[seen.length - 1] ?? [];
  }) as SqlExecutor;
  const handler = createGridHandler({
    def: DEF,
    execute,
    basePath: BASE_PATH,
    moves: moves ?? undefined,
    onError: () => undefined,
  });
  const handle = (path: string, init?: RequestInit) =>
    handler(new Request(`${ORIGIN}${BASE_PATH}${path}`, init));
  return { handle, seen };
}

describe("POST /order with a lane", () => {
  test("the lane goes through moves.change first, then one statement writes the place", async () => {
    const row = { id: A, status: "done", position: 2.5 };
    const { moves, changes } = createMoves();
    const { handle, seen } = createHandler([[row]], moves);
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "done" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([row]);
    expect(changes).toEqual([[A, "done"]]);
    expect(seen).toHaveLength(1);
    expect(seen[0].values).toEqual([A, B]);
    expect(seen[0].text).not.toContain("status =");
  });

  test("a move within its lane calls no hook", async () => {
    const { moves, changes } = createMoves();
    const { handle } = createHandler([[{ id: A, position: 1.5 }]], moves);
    const response = await handle("/order", post({ id: A, after: B }));
    expect(response.status).toBe(200);
    expect(changes).toEqual([]);
  });

  test("a lane the hook refuses writes no place and keeps the hook's own answer", async () => {
    const { handle, seen } = createHandler([], createMoves(true).moves);
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "done" }),
    );
    expect(response.status).toBe(409);
    expect(((await response.json()) as ErrorBody).code).toBe(
      "transition_refused",
    );
    expect(seen).toHaveLength(0);
  });

  test("a place that cannot be written is a 409 move_conflict that names no row", async () => {
    const { handle } = createHandler([[]]);
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "done" }),
    );
    expect(response.status).toBe(409);
    expect((await response.json()) as ErrorBody).toMatchObject({
      code: "move_conflict",
      params: {},
    });
  });

  test("a lane that is not one of the field's values never runs", async () => {
    const { moves, changes } = createMoves();
    const { handle, seen } = createHandler([], moves);
    for (const lane of ["closed", 7, ""]) {
      const response = await handle("/order", post({ id: A, after: B, lane }));
      expect(response.status).toBe(400);
      expect(((await response.json()) as ErrorBody).code).toBe("invalid_value");
    }
    expect(seen).toHaveLength(0);
    expect(changes).toEqual([]);
  });

  test("a lane with no moves configured is a 404", async () => {
    const { handle, seen } = createHandler([], null);
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "done" }),
    );
    expect(response.status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  test("the client source posts the lane with the move", async () => {
    const original = globalThis.fetch;
    const { moves, changes } = createMoves();
    const { handle } = createHandler([[{ id: A, status: "done" }]], moves);
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) =>
      handle(String(input).slice(BASE_PATH.length), init)) as typeof fetch;
    try {
      const source = createHttpSource(DEF, BASE_PATH);
      await source.reorderRow({
        id: A,
        index: 0,
        after: B,
        before: null,
        lane: "done",
      });
      expect(changes).toEqual([[A, "done"]]);
    } finally {
      globalThis.fetch = original;
    }
  });
});
