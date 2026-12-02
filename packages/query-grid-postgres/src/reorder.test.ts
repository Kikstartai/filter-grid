import { describe, expect, test } from "bun:test";

import { decodeQuery, type GridRow } from "@kikstart/query-grid";
import { createHttpSource, type ErrorBody } from "@kikstart/query-grid/http";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { createGridHandler } from "./grid-handler.ts";
import { validateGridDef } from "./index-defs.ts";
import type { SqlExecutor } from "./query-runner.ts";
import {
  generateGridMigration,
  listIndexDdl,
  listMissingIndexes,
} from "./schema-ddl.ts";
import { buildMoveSql, buildPageSql, type SqlQuery } from "./sql-builder.ts";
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

function createHandler(def: PostgresGridDef, answer: GridRow[] = []) {
  const sent: SqlQuery[] = [];
  const execute = (async (sql: SqlQuery) => {
    sent.push(sql);
    return answer;
  }) as SqlExecutor;
  const handler = createGridHandler({
    def,
    execute,
    basePath: BASE_PATH,
    onError: () => undefined,
  });
  const handle = (path: string, init?: RequestInit) =>
    handler(new Request(`${ORIGIN}${BASE_PATH}${path}`, init));
  return { handle, sent };
}

describe("POST /order", () => {
  test("runs one statement that moves the row and answers the rows it changed", async () => {
    const { handle, sent } = createHandler(DEF, [{ id: A, position: 2.5 }]);
    const response = await handle(
      "/order",
      post({ id: A, after: B, before: C }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ id: A, position: 2.5 }]);
    expect(sent).toHaveLength(1);
    expect(sent[0].values).toEqual([A, B]);
    expect(sent[0].text).toContain("FOR UPDATE");
    expect(sent[0].text).toStartWith("WITH a AS");
    await handle("/order", post({ id: A, before: C }));
    expect(sent[1].values).toEqual([A, C]);
  });

  test("a body with a bad id, or with no neighbour at all, never runs", async () => {
    const { handle, sent } = createHandler(DEF);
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
    expect(sent).toHaveLength(0);
  });

  test("without a reorder column it is a 404, a GET is a 405 and a missing row is a 409 move_conflict", async () => {
    expect(
      (
        await createHandler(TEST_DEF).handle(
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

  test("the client source posts the move and reads the rows back", async () => {
    const original = globalThis.fetch;
    const { handle } = createHandler(DEF, [{ id: A, position: 9 }]);
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) =>
      handle(String(input).slice(BASE_PATH.length), init)) as typeof fetch;
    try {
      const source = createHttpSource(DEF, BASE_PATH);
      const changed = await source.reorderRow({
        id: A,
        index: 1,
        after: B,
        before: null,
      });
      expect(changed).toEqual([{ id: A, position: 9 }]);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("the move statement", () => {
  test("a drop below reads the next row forward, a top drop the row before backward", () => {
    const down = buildMoveSql(DEF, { id: A, after: B, before: null }).text;
    expect(down).toContain("(t.position, t.id) > (a.v, a.k)");
    expect(down).toContain("ORDER BY t.position ASC, t.id ASC LIMIT 1");
    expect(down).toContain("floor(a.v) + 1");
    const up = buildMoveSql(DEF, { id: A, after: null, before: B }).text;
    expect(up).toContain("(t.position, t.id) < (a.v, a.k)");
    expect(up).toContain("ORDER BY t.position DESC, t.id DESC LIMIT 1");
    expect(up).toContain("ceil(a.v) - 1");
  });

  test("it returns the rows it wrote with the reorder column read as float8", () => {
    const text = buildMoveSql(DEF, { id: A, after: B, before: null }).text;
    expect(text).toContain("RETURNING ");
    expect(text).toContain("t.position::float8 AS position");
  });

  test("a def with no reorder column has no move", () => {
    expect(() =>
      buildMoveSql(TEST_DEF, { id: A, after: B, before: null }),
    ).toThrow();
  });
});

describe("manual order on the server", () => {
  test("a page sorted by the column reads it as float8 and keys the cursor on it", () => {
    const query = decodeQuery(DEF, new URLSearchParams("sort=position.asc"));
    const { text } = buildPageSql(DEF, query, 50);
    expect(text).toContain("t.position::float8 AS position");
    expect(text).toContain("ORDER BY t.position ASC, t.id ASC");
  });

  test("the column implies its index, and the migration adds the column first", () => {
    const ddl = listIndexDdl(DEF).find((index) =>
      index.columns.includes("position"),
    );
    expect(ddl?.ddl).toBe(
      "CREATE INDEX CONCURRENTLY IF NOT EXISTS auto_things_position ON things USING btree (position, id);",
    );
    const migration = generateGridMigration(DEF);
    const column = migration.indexOf(
      "ALTER TABLE things ADD COLUMN IF NOT EXISTS position numeric;",
    );
    expect(column).toBeGreaterThan(0);
    expect(column).toBeLessThan(migration.indexOf("auto_things_position ON"));
    expect(migration).toContain(
      "things.position is %, not numeric: convert it once with ALTER TABLE things ALTER COLUMN position TYPE numeric",
    );
    expect(listMissingIndexes(DEF, []).map((index) => index.name)).toContain(
      "auto_things_position",
    );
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

describe("the reorder column holds a value in every row", () => {
  test("the migration holds the column to NOT NULL without a blocking scan, and the move skips a row with none", () => {
    const migration = generateGridMigration(DEF);
    expect(migration).toContain(
      "ADD CONSTRAINT things_position_present CHECK (position IS NOT NULL) NOT VALID;",
    );
    expect(migration).toContain(
      "ALTER TABLE things VALIDATE CONSTRAINT things_position_present;",
    );
    expect(migration).toContain(
      "ALTER TABLE things ALTER COLUMN position SET NOT NULL;",
    );
    expect(buildMoveSql(DEF, { id: A, after: B, before: null }).text).toContain(
      "position IS NOT NULL",
    );
  });
});
