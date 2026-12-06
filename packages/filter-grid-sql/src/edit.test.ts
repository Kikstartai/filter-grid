import { describe, expect, test } from "bun:test";

import {
  type CellEdit,
  type EditFailure,
  type SaveEditsResult,
} from "@kikstart/filter-grid";

import { buildEditSql, listEditFailures } from "./sql.ts";
import { TEST_DEF } from "./sql-def.fixture.ts";
import type { SqlGridDef } from "./sql-def.ts";
import type { SqlTransitions } from "./sql-moves.ts";
import {
  createSqlSource,
  type SqlEditOptions,
  type SqlExecutor,
} from "./sql-source.ts";
import type { SqlQuery } from "./sql.ts";

const A = "018f4b5e-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const DEF = { ...TEST_DEF, reorderField: "position" };
const EDIT: SqlEditOptions = {
  fields: ["name", "note", "total", "status", "id", "position"],
};
const TRANSITIONS: SqlTransitions = {
  relation: "transitions",
  from: "from_status",
  to: "to_status",
};

function edit(id: string, field: string, value: unknown, expected: unknown) {
  return { id, field, value, expected } as CellEdit;
}

interface Saver {
  sent: SqlQuery[];
  save: (edits: unknown) => Promise<SaveEditsResult>;
}

function createSaver(
  rows: object[],
  def: SqlGridDef = DEF,
  options: SqlEditOptions = EDIT,
): Saver {
  const sent: SqlQuery[] = [];
  const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
    if (sql.text.includes('AS "from"')) {
      return [{ from: "open", to: "done" }] as T[];
    }
    sent.push(sql);
    return rows as T[];
  };
  const { saveEdits } = createSqlSource(def, execute, { edit: options });
  const save = async (edits: unknown) =>
    (await saveEdits?.(edits as CellEdit[])) as SaveEditsResult;
  return { sent, save };
}

function listCodes(result: SaveEditsResult): string[] {
  return result.saved
    ? []
    : result.failures.map((failure: EditFailure) => failure.code);
}

const WRITTEN_ROW = { id: A, name: "Hello" };
const WRITTEN = { failures: null, rows: [WRITTEN_ROW] };

describe("saveEdits", () => {
  test("it writes every cell in one statement with every value bound", async () => {
    const { sent, save } = createSaver([WRITTEN]);
    const result = await save([
      edit(A, "name", "Hello", "Old"),
      edit(A, "total", 1250, 900),
      edit(B.toUpperCase(), "note", null, "x"),
    ]);
    expect(result).toEqual({ saved: true, rows: [WRITTEN_ROW] });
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
    const { sent, save } = createSaver([]);
    const result = await save([
      edit(A, "name", "Fine", "Old"),
      edit(A, "region", "south", "north"),
      edit(A, "nope", "x", "y"),
    ]);
    expect(result).toEqual({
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
    const { sent, save } = createSaver([]);
    const result = await save([edit(A, "id", B, A), edit(A, "position", 2, 1)]);
    expect(listCodes(result)).toEqual(["not_editable", "not_editable"]);
    expect(sent).toHaveLength(0);
  });

  test("a value that fails the def's check is refused with its code", async () => {
    const { sent, save } = createSaver([]);
    const result = await save([
      edit(A, "name", "", "Old"),
      edit(A, "total", 12.5, 900),
    ]);
    expect(listCodes(result)).toEqual(["required", "wrong_type"]);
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
    const { sent, save } = createSaver([WRITTEN], tagged, {
      fields: [...EDIT.fields, "tags"],
    });
    const result = await save([
      edit(A, "name", "Short", "y".repeat(2001)),
      edit(A, "tags", ["a"], ["a", "", "a"]),
    ]);
    expect(result.saved).toBe(true);
    expect(sent).toHaveLength(1);
  });

  test("the lane field is editable only with transitions and authorize, and along its transitions", async () => {
    const without = createSaver([]);
    expect(
      listCodes(await without.save([edit(A, "status", "done", "open")])),
    ).toEqual(["not_editable"]);

    const hookOnly = createSaver([], DEF, {
      ...EDIT,
      transitions: TRANSITIONS,
    });
    expect(
      listCodes(await hookOnly.save([edit(A, "status", "done", "open")])),
    ).toEqual(["not_editable"]);

    const { sent, save } = createSaver([WRITTEN], DEF, {
      ...EDIT,
      transitions: TRANSITIONS,
      authorize: () => [],
    });
    expect(await save([edit(A, "status", "open", "done")])).toEqual({
      saved: false,
      failures: [
        {
          id: A,
          field: "status",
          code: "transition_refused",
          params: { field: "status", to: "open" },
        },
      ],
    });
    expect(sent).toHaveLength(0);
    expect(await save([edit(A, "status", "done", "open")])).toEqual({
      saved: true,
      rows: [WRITTEN_ROW],
    });
    expect(sent).toHaveLength(1);
  });

  test("a conflict writes nothing and names the cell with its current value", async () => {
    const { save } = createSaver([
      {
        failures: [
          { k: A, missing: false, c0: true, v0: "Theirs" },
          { k: B, missing: true, c0: false, v0: null },
        ],
        rows: null,
      },
    ]);
    const result = await save([
      edit(A, "name", "Mine", "Old"),
      edit(B, "name", "Ghost", "Old"),
    ]);
    expect(result).toEqual({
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
    const { sent, save } = createSaver([], { ...DEF, editLimit: 2 });
    await expect(
      save([
        edit(A, "name", "1", "x"),
        edit(A, "note", "2", "x"),
        edit(B, "name", "3", "x"),
      ]),
    ).rejects.toMatchObject({ code: "too_many_edits", params: { max: 2 } });
    expect(sent).toHaveLength(0);
  });

  test("the authorize hook refuses cells with its own codes", async () => {
    const asked: CellEdit[][] = [];
    const { sent, save } = createSaver([WRITTEN], DEF, {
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
    });
    expect(await save([edit(A, "name", "secret", "Old")])).toEqual({
      saved: false,
      failures: [{ id: A, field: "name", code: "forbidden", params: {} }],
    });
    expect(sent).toHaveLength(0);
    expect(await save([edit(A, "name", "public", "Old")])).toEqual({
      saved: true,
      rows: [WRITTEN_ROW],
    });
    expect(asked).toHaveLength(2);
  });

  test("a malformed batch, a bad id or a repeated cell is refused", async () => {
    const { sent, save } = createSaver([]);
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
      await expect(save(edits)).rejects.toMatchObject({
        code: "invalid_value",
      });
    }
    expect(sent).toHaveLength(0);
    const byNumber = createSaver([WRITTEN], { ...DEF, key: "number" });
    await expect(
      byNumber.save([
        edit("01", "name", "x", "y"),
        edit("1", "name", "z", "y"),
      ]),
    ).rejects.toMatchObject({ code: "invalid_value" });
    await byNumber.save([edit("01", "name", "x", "y")]);
    expect(byNumber.sent[0].values).toContain("1");
  });

  test("no edits is a save that touches nothing", async () => {
    const { sent, save } = createSaver([]);
    expect(await save([])).toEqual({ saved: true, rows: [] });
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
