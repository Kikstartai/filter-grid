import { describe, expect, test } from "bun:test";

import type { GridRow } from "@kikstart/query-grid";
import { createHttpSource, type ErrorBody } from "@kikstart/query-grid/http";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { createGridHandler, type GridMoves } from "./grid-handler.ts";
import type { SqlExecutor } from "./query-runner.ts";
import { buildMoveSql, type SqlQuery } from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

const ORIGIN = "http://grid.test";
const BASE_PATH = "/api/things";
const A = "018f4b5e-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const DEF: PostgresGridDef = { ...TEST_DEF, reorderField: "position" };

const MOVES: GridMoves = {
  transitions: async () => [
    ["open", "done"],
    ["done", "open"],
  ],
  change: async (id, to) => ({ id, status: to }),
  orderInLanes: true,
};

function post(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

function createHandler(answers: GridRow[][], moves: GridMoves | null = MOVES) {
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
  test("one statement sets the lane and the place, only from a lane allowed to move there", async () => {
    const row = { id: A, status: "done", position: 2.5 };
    const { handle, seen } = createHandler([[row]]);
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "done" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([row]);
    expect(seen).toHaveLength(1);
    expect(seen[0].values).toEqual([A, B, "done", "done", "open"]);
    expect(seen[0].text).toContain("status IN (");
    expect(seen[0].text).toContain("status = CASE WHEN");
    expect(seen[0].text).toMatch(
      /WHERE t\.id = changes\.target AND \(t\.id <> \$1::uuid OR t\.status IN \(/,
    );
  });

  test("a move with no lane writes no lane", () => {
    const sql = buildMoveSql(DEF, { id: A, after: B, before: null });
    expect(sql.text).not.toContain("status IN");
    expect(sql.text).not.toContain("status = CASE");
  });

  test("a row the transitions keep out and a missing row get the same 409, so it says nothing of which rows exist", async () => {
    const { handle, seen } = createHandler([[]]);
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "done" }),
    );
    expect(response.status).toBe(409);
    expect(((await response.json()) as ErrorBody).code).toBe(
      "transition_refused",
    );
    expect(seen).toHaveLength(1);
  });

  test("moves that do not opt in to order in lanes refuse a lane with 404", async () => {
    const { handle, seen } = createHandler([], {
      ...MOVES,
      orderInLanes: false,
    });
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "done" }),
    );
    expect(response.status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  test("a lane that is not one of the field's values never runs", async () => {
    const { handle, seen } = createHandler([]);
    for (const lane of ["closed", 7, ""]) {
      const response = await handle("/order", post({ id: A, after: B, lane }));
      expect(response.status).toBe(400);
      expect(((await response.json()) as ErrorBody).code).toBe("invalid_value");
    }
    expect(seen).toHaveLength(0);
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
    const { handle, seen } = createHandler([[{ id: A, status: "done" }]]);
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
      expect(seen[0].values).toContain("done");
    } finally {
      globalThis.fetch = original;
    }
  });
});
