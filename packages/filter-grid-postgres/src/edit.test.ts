import { describe, expect, test } from "bun:test";

import {
  DEFAULT_LIMITS,
  type CellEdit,
  type EditFailure,
} from "@kikstart/filter-grid";
import type { ErrorBody } from "@kikstart/filter-grid/http";

import { buildEditSql, listEditFailures } from "./edit-sql.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import {
  createGridHandler,
  type GridHandlerConfig,
  type GridMoves,
} from "./grid-handler.ts";
import type { SqlExecutor } from "./query-runner.ts";
import type { SqlQuery } from "./sql-builder.ts";

const ORIGIN = "http://grid.test";
const BASE_PATH = "/api/things";
const A = "018f4b5e-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const DEF = { ...TEST_DEF, reorderField: "position" };
const EDIT = { fields: ["name", "note", "total", "status", "id", "position"] };
const MOVES: GridMoves = {
  transitions: async () => [["open", "done"]],
  change: async (id, to) => ({ id, status: to }),
};

function edit(id: string, field: string, value: unknown, expected: unknown) {
  return { id, field, value, expected } as CellEdit;
}

function createHandler(rows: object[], extra: Partial<GridHandlerConfig> = {}) {
  const sent: SqlQuery[] = [];
  const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
    sent.push(sql);
    return rows as T[];
  };
  const handler = createGridHandler({
    def: DEF,
    execute,
    basePath: BASE_PATH,
    edit: EDIT,
    ...extra,
  });
  const post = (edits: unknown, type = "application/json") =>
    handler(
      new Request(`${ORIGIN}${BASE_PATH}/edit`, {
        method: "POST",
        headers: { "content-type": type },
        body: JSON.stringify({ edits }),
      }),
    );
  const get = (path: string) =>
    handler(new Request(`${ORIGIN}${BASE_PATH}${path}`));
  return { sent, post, get };
}

const WRITTEN_ROW = { id: A, name: "Hello" };
const WRITTEN = { failures: null, rows: [WRITTEN_ROW] };

describe("POST /edit", () => {
  test("it writes every cell in one statement with every value bound", async () => {
    const { sent, post } = createHandler([WRITTEN]);
    const response = await post([
      edit(A, "name", "Hello", "Old"),
      edit(A, "total", 1250, 900),
      edit(B.toUpperCase(), "note", null, "x"),
    ]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      saved: true,
      rows: [WRITTEN_ROW],
    });
    expect(sent).toHaveLength(1);
    const [{ text, values }] = sent;
    expect(text).toContain("FOR UPDATE");
    expect(text).toContain("ORDER BY t.id");
    expect(text).toContain("UPDATE things AS t SET");
    expect(text).toContain(
      "NOT EXISTS (SELECT 1 FROM checked WHERE missing OR c0 OR c1 OR c2)",
    );
    expect(text).toContain("RETURNING t.*");
    expect(text).toContain("json_agg(saved)");
    expect(text).not.toContain("Hello");
    expect(text).not.toContain("1250");
    expect(values).toEqual([
      "true",
      "1250",
      "900",
      "true",
      "Hello",
      "Old",
      "false",
      null,
      null,
      A,
      "false",
      null,
      null,
      "false",
      null,
      null,
      "true",
      null,
      "x",
      B,
    ]);
  });

  test("a field that is not editable is refused before any SQL", async () => {
    const { sent, post } = createHandler([]);
    const response = await post([
      edit(A, "name", "Fine", "Old"),
      edit(A, "region", "south", "north"),
      edit(A, "nope", "x", "y"),
    ]);
    expect(await response.json()).toEqual({
      saved: false,
      failures: [
        {
          id: A,
          field: "region",
          code: "not_editable",
          params: { field: "region" },
        },
        {
          id: A,
          field: "nope",
          code: "not_editable",
          params: { field: "nope" },
        },
      ],
    });
    expect(sent).toHaveLength(0);
  });

  test("the key and the manual-order field are never editable, even when listed", async () => {
    const { sent, post, get } = createHandler([]);
    const response = await post([
      edit(A, "id", B, A),
      edit(A, "position", 2, 1),
    ]);
    const body = (await response.json()) as { failures: EditFailure[] };
    expect(body.failures.map((failure) => failure.code)).toEqual([
      "not_editable",
      "not_editable",
    ]);
    expect(sent).toHaveLength(0);
    const limits = (await (await get("/limits")).json()) as {
      editable: string[];
    };
    expect(limits.editable).toEqual(["name", "note", "total"]);
  });

  test("a value that fails the def's check is refused with its code", async () => {
    const { sent, post } = createHandler([]);
    const response = await post([
      edit(A, "name", "", "Old"),
      edit(A, "total", 12.5, 900),
    ]);
    const body = (await response.json()) as { failures: EditFailure[] };
    expect(body.failures.map((failure) => failure.code)).toEqual([
      "required",
      "wrong_type",
    ]);
    expect(sent).toHaveLength(0);
  });

  test("an expected value is held to its column's shape, not the field's rules", async () => {
    const tagged = {
      ...DEF,
      fields: [
        ...DEF.fields,
        { key: "tags", label: "Tags", type: "array" as const },
      ],
    };
    const { sent, post } = createHandler([WRITTEN], {
      def: tagged,
      edit: { fields: [...EDIT.fields, "tags"] },
    });
    const response = await post([
      edit(A, "name", "Short", "y".repeat(2001)),
      edit(A, "tags", ["a"], ["a", "", "a"]),
    ]);
    expect(response.status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  test("the lane field is editable only with the board's hook and authorize, and along its transitions", async () => {
    const without = createHandler([]);
    const refused = (await (
      await without.post([edit(A, "status", "done", "open")])
    ).json()) as { failures: EditFailure[] };
    expect(refused.failures[0].code).toBe("not_editable");

    const hookOnly = createHandler([], { moves: MOVES });
    const unguarded = (await (
      await hookOnly.post([edit(A, "status", "done", "open")])
    ).json()) as { failures: EditFailure[] };
    expect(unguarded.failures[0].code).toBe("not_editable");

    const { sent, post, get } = createHandler([WRITTEN], {
      moves: MOVES,
      edit: { ...EDIT, authorize: () => [] },
    });
    const outside = (await (
      await post([edit(A, "status", "open", "done")])
    ).json()) as { failures: EditFailure[] };
    expect(outside.failures).toEqual([
      {
        id: A,
        field: "status",
        code: "transition_refused",
        params: { field: "status", to: "open" },
      },
    ]);
    expect(sent).toHaveLength(0);
    const allowed = await post([edit(A, "status", "done", "open")]);
    expect(await allowed.json()).toEqual({ saved: true, rows: [WRITTEN_ROW] });
    expect(sent).toHaveLength(1);
    const limits = (await (await get("/limits")).json()) as {
      editable: string[];
    };
    expect(limits.editable).toContain("status");
  });

  test("a conflict writes nothing and names the cell with its current value", async () => {
    const { post } = createHandler([
      {
        failures: [
          { k: A, missing: false, c0: true, v0: "Theirs" },
          { k: B, missing: true, c0: false, v0: null },
        ],
        rows: null,
      },
    ]);
    const response = await post([
      edit(A, "name", "Mine", "Old"),
      edit(B, "name", "Ghost", "Old"),
    ]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      saved: false,
      failures: [
        {
          id: A,
          field: "name",
          code: "conflict",
          params: { field: "name" },
          current: "Theirs",
        },
        {
          id: B,
          field: "name",
          code: "unknown_row",
          params: { field: "name" },
        },
      ],
    });
  });

  test("more cells than editLimit are refused whole", async () => {
    const { sent, post } = createHandler([], { def: { ...DEF, editLimit: 2 } });
    const response = await post([
      edit(A, "name", "1", "x"),
      edit(A, "note", "2", "x"),
      edit(B, "name", "3", "x"),
    ]);
    expect(response.status).toBe(400);
    const body = (await response.json()) as ErrorBody;
    expect(body.code).toBe("too_many_edits");
    expect(body.params).toEqual({ max: 2 });
    expect(sent).toHaveLength(0);
  });

  test("the authorize hook refuses cells with its own codes", async () => {
    const asked: CellEdit[][] = [];
    const { sent, post } = createHandler([WRITTEN], {
      edit: {
        ...EDIT,
        authorize: async (edits) => {
          asked.push(edits);
          return edits
            .filter((item) => item.value === "secret")
            .map((item) => ({
              id: item.id,
              field: item.field,
              code: "forbidden",
              params: {},
            }));
        },
      },
    });
    const denied = await post([edit(A, "name", "secret", "Old")]);
    expect(await denied.json()).toEqual({
      saved: false,
      failures: [{ id: A, field: "name", code: "forbidden", params: {} }],
    });
    expect(sent).toHaveLength(0);
    const allowed = await post([edit(A, "name", "public", "Old")]);
    expect(await allowed.json()).toEqual({ saved: true, rows: [WRITTEN_ROW] });
    expect(asked).toHaveLength(2);
  });

  test("without the edit option the route is not found and limits declare nothing", async () => {
    const { post, get } = createHandler([], { edit: undefined });
    const response = await post([edit(A, "name", "x", "y")]);
    expect(response.status).toBe(404);
    expect(((await response.json()) as ErrorBody).code).toBe("not_found");
    expect(await (await get("/limits")).json()).toEqual(DEFAULT_LIMITS);
  });

  test("a malformed body, a bad id, a repeated cell or a GET is refused", async () => {
    const { sent, post, get } = createHandler([]);
    for (const edits of [
      "nope",
      [{ id: A, field: "name" }],
      [edit("not-a-uuid", "name", "x", "y")],
      [edit(A, "name", "x", "y"), edit(A, "name", "z", "y")],
      [edit(A, "name", "x", "y"), edit(A.toUpperCase(), "name", "z", "y")],
      [edit(A, "total", 5, "five")],
      [edit(A, "total", 5, "")],
      [edit(A, "name", "x", ["y"])],
    ]) {
      const response = await post(edits);
      expect(response.status).toBe(400);
      expect(((await response.json()) as ErrorBody).code).toBe("invalid_value");
    }
    expect((await post([edit(A, "name", "x", "y")], "text/plain")).status).toBe(
      400,
    );
    expect((await get("/edit")).status).toBe(405);
    expect(sent).toHaveLength(0);
    const byNumber = createHandler([], { def: { ...DEF, key: "number" } });
    const padded = await byNumber.post([
      edit("01", "name", "x", "y"),
      edit("1", "name", "z", "y"),
    ]);
    expect(padded.status).toBe(400);
    const single = await byNumber.post([edit("01", "name", "x", "y")]);
    expect(single.status).toBe(200);
    expect(byNumber.sent[0].values).toContain("1");
  });

  test("no edits is a save that touches nothing", async () => {
    const { sent, post } = createHandler([]);
    expect(await (await post([])).json()).toEqual({ saved: true, rows: [] });
    expect(sent).toHaveLength(0);
  });
});

describe("the edit statement", () => {
  test("more bound values than Postgres takes are refused before any SQL", () => {
    const wide = { ...TEST_DEF, fields: TEST_DEF.fields };
    const edits = Array.from({ length: 16_400 }, (_, at) =>
      edit(`${at}`, "name", "x", "y"),
    );
    expect(() => buildEditSql(wide, edits)).toThrow("too_many_edits");
  });

  test("a date-time is compared to the minute and a nullable text treats empty as null", () => {
    const sql = buildEditSql(TEST_DEF, [
      edit(A, "created_at", "2026-03-04T10:30:00.000Z", "2026-03-04T10:00:00Z"),
      edit(A, "note", "x", null),
    ]);
    expect(sql.text).toContain(
      "date_trunc('minute', l.created_at) IS DISTINCT FROM date_trunc('minute', i.o0)",
    );
    expect(sql.text).toContain(
      "coalesce(l.note, '') IS DISTINCT FROM coalesce(i.o1, '')",
    );
    expect(sql.fields.map((field) => field.key)).toEqual([
      "created_at",
      "note",
    ]);
  });

  test("a decimal is compared as the float8 it was read as", () => {
    const sql = buildEditSql(
      {
        ...TEST_DEF,
        fields: [
          ...TEST_DEF.fields,
          { key: "ratio", label: "Ratio", type: "decimal" },
        ],
      },
      [edit(A, "ratio", 0.5, 0.123456789012345)],
    );
    expect(sql.text).toContain("l.ratio::float8 IS DISTINCT FROM i.o0::float8");
  });

  test("failures are read back per cell", () => {
    const edits = [edit(A, "name", "x", "y"), edit(A, "note", "x", null)];
    const sql = buildEditSql(TEST_DEF, edits);
    const failures = listEditFailures(sql, edits, [
      {
        k: A,
        missing: false,
        c0: false,
        v0: "y",
        c1: true,
        v1: "z",
      },
    ]);
    expect(failures).toEqual([
      {
        id: A,
        field: "note",
        code: "conflict",
        params: { field: "note" },
        current: "z",
      },
    ]);
  });

  test("a failure is matched to its edit by the exact key, so text keys that differ in case stay apart", () => {
    const byName = { ...TEST_DEF, key: "name" };
    const named = [
      edit("Ab", "note", "x", null),
      edit("ab", "note", "x", null),
    ];
    expect(
      listEditFailures(buildEditSql(byName, named), named, [
        { k: "Ab", missing: false, c0: false, v0: null },
        { k: "ab", missing: false, c0: true, v0: "z" },
      ]).map((failure) => failure.id),
    ).toEqual(["ab"]);
  });
});
