import { describe, expect, test } from "bun:test";

import { decodeQuery, type GridRow } from "@kikstart/filter-grid";
import {
  createHttpSource,
  type ErrorBody,
  type ReorderBody,
} from "@kikstart/filter-grid/http";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { createGridHandler, type GridMoves } from "./grid-handler.ts";
import { validateGridDef } from "./index-defs.ts";
import type { SqlExecutor } from "./query-runner.ts";
import { buildPageSql, QueryRejected } from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

const ORIGIN = "http://grid.test";
const BASE_PATH = "/api/things";
const A = "018f4b5e-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const C = "018f4b5e-0000-7000-8000-000000000003";
const DEF: PostgresGridDef = { ...TEST_DEF, reorderField: "position" };

function post(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

interface Recorded {
  calls: string[];
  moves: ReorderBody[];
  sql: number;
}

function createHandler(
  def: PostgresGridDef,
  answer: GridRow[] = [],
  overrides: Partial<GridMoves> | null = {},
) {
  const recorded: Recorded = { calls: [], moves: [], sql: 0 };
  const execute = (async () => {
    recorded.sql += 1;
    return [];
  }) as SqlExecutor;
  const moves: GridMoves | undefined =
    overrides === null
      ? undefined
      : {
          transitions: async () => [["open", "done"]],
          change: async (id, to) => {
            recorded.calls.push(`change:${id}:${to}`);
            if (to === "held") {
              throw new QueryRejected(
                "transition_refused",
                "transition_refused",
                {
                  to,
                },
              );
            }
            return { id, status: to };
          },
          reorder: async (move) => {
            recorded.calls.push(`reorder:${move.id}`);
            recorded.moves.push(move);
            return answer;
          },
          ...overrides,
        };
  const handler = createGridHandler({
    def,
    execute,
    basePath: BASE_PATH,
    moves,
    onError: () => undefined,
  });
  const handle = (path: string, init?: RequestInit) =>
    handler(new Request(`${ORIGIN}${BASE_PATH}${path}`, init));
  return { handle, recorded };
}

describe("POST /order", () => {
  test("hands the checked move to the application's reorder callback and answers the rows it changed, writing no SQL itself", async () => {
    const { handle, recorded } = createHandler(DEF, [{ id: A, position: 2.5 }]);
    const response = await handle(
      "/order",
      post({ id: A, after: B, before: C }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ id: A, position: 2.5 }]);
    expect(recorded.moves).toEqual([{ id: A, after: B, before: C }]);
    expect(recorded.sql).toBe(0);
    await handle("/order", post({ id: A.toUpperCase(), before: C }));
    expect(recorded.moves[1]).toEqual({ id: A, after: null, before: C });
  });

  test("a body with a bad id, or with no neighbour at all, never reaches the callback", async () => {
    const { handle, recorded } = createHandler(DEF);
    const bodies = [
      { id: "nope", after: B },
      { id: A, after: "x; DROP TABLE things" },
      { id: A, before: 7 },
      { id: A },
      { id: A, after: A },
      { id: A, after: A.toUpperCase() },
      { id: A, after: B, before: B },
      { id: A, after: B, before: "nope" },
      null,
    ];
    for (const body of bodies) {
      const response = await handle("/order", post(body));
      expect(response.status).toBe(400);
      expect(((await response.json()) as ErrorBody).code).toBe("invalid_value");
    }
    const form = await handle("/order", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ id: A, after: B }),
    });
    expect(form.status).toBe(400);
    expect(recorded.calls).toHaveLength(0);
  });

  test("without a reorder column or a reorder callback it is a 404, a GET is a 405 and no changed row is a 409 move_conflict", async () => {
    expect(
      (
        await createHandler(TEST_DEF).handle(
          "/order",
          post({ id: A, after: B }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await createHandler(DEF, [], { reorder: undefined }).handle(
          "/order",
          post({ id: A, after: B }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await createHandler(DEF, [], null).handle(
          "/order",
          post({ id: A, after: B }),
        )
      ).status,
    ).toBe(404);
    const { handle } = createHandler(DEF);
    expect((await handle("/order")).status).toBe(405);
    const missing = await handle("/order", post({ id: A, after: B }));
    expect(missing.status).toBe(409);
    expect((await missing.json()) as ErrorBody).toMatchObject({
      code: "move_conflict",
      params: {},
    });
  });

  test("a lane goes through the change callback first, then the reorder callback places the row", async () => {
    const { handle, recorded } = createHandler(DEF, [{ id: A }]);
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "done" }),
    );
    expect(response.status).toBe(200);
    expect(recorded.calls).toEqual([`change:${A}:done`, `reorder:${A}`]);
    expect(recorded.moves[0]).toEqual({
      id: A,
      after: B,
      before: null,
      lane: "done",
    });
  });

  test("a move within its lane calls no change", async () => {
    const { handle, recorded } = createHandler(DEF, [{ id: A }]);
    await handle("/order", post({ id: A, after: B }));
    expect(recorded.calls).toEqual([`reorder:${A}`]);
  });

  test("a lane the change callback refuses places nothing and keeps the callback's own answer", async () => {
    const def: PostgresGridDef = {
      ...DEF,
      fields: DEF.fields.map((field) =>
        field.key === "status"
          ? {
              ...field,
              options: [
                ...(field.options ?? []),
                { value: "held", label: "Held" },
              ],
            }
          : field,
      ),
    };
    const { handle, recorded } = createHandler(def, [{ id: A }]);
    const blocked = await handle(
      "/order",
      post({ id: A, after: B, lane: "held" }),
    );
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as ErrorBody).code).toBe(
      "transition_refused",
    );
    expect(recorded.calls).toEqual([`change:${A}:held`]);
  });

  test("a lane that is not one of the field's values never runs", async () => {
    const { handle, recorded } = createHandler(DEF, [{ id: A }]);
    const response = await handle(
      "/order",
      post({ id: A, after: B, lane: "nowhere" }),
    );
    expect(response.status).toBe(400);
    expect(recorded.calls).toHaveLength(0);
  });

  test("the client source posts the move, with its lane, and reads the rows back", async () => {
    const original = globalThis.fetch;
    const { handle, recorded } = createHandler(DEF, [{ id: A, position: 9 }]);
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) =>
      handle(String(input).slice(BASE_PATH.length), init)) as typeof fetch;
    try {
      const source = createHttpSource(DEF, BASE_PATH);
      const changed = await source.reorderRow({
        id: A,
        index: 1,
        after: B,
        before: null,
        lane: "done",
      });
      expect(changed).toEqual([{ id: A, position: 9 }]);
      expect(recorded.moves[0].lane).toBe("done");
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("manual order on the server", () => {
  test("a page sorted by the column reads it as float8 and keys the cursor on it", () => {
    const query = decodeQuery(DEF, new URLSearchParams("sort=position.asc"));
    const { text } = buildPageSql(DEF, query, 50);
    expect(text).toContain("t.position::float8 AS position");
    expect(text).toContain("ORDER BY t.position ASC, t.id ASC");
  });

  test("the column is no field, and its name is a plain column", () => {
    expect(validateGridDef(DEF)).toEqual([]);
    expect(validateGridDef({ ...DEF, reorderField: "total" })).toEqual([
      "reorderField: total is a field; the reorder column is never one of the fields",
    ]);
    expect(validateGridDef({ ...DEF, reorderField: "Bad Name" })).toEqual([
      "reorderField: Bad Name is not a plain column name",
    ]);
  });
});
