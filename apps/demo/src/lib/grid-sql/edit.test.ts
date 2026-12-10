import { describe, expect, test } from "bun:test";

import {
  listCellChecks,
  type CellEdit,
  type SaveEditsResult,
} from "@kikstart/filter-grid";
import { EDIT_CHECKS } from "@/lib/grid-query";

import { recordingExecutor, TEST_DEF } from "./sql-def.fixture";
import type { SqlGridDef } from "./sql-def";
import { buildEditSql } from "./sql-edits";
import type { SqlExecutor } from "./sql-reads";
import { sqlMoveRow, sqlSaveEdits, type SqlEditRules } from "./sql-writes";
import type { SqlWrite } from "./sql-write";
import type { SqlQuery } from "./sql";

const A = "018f4b5e-0000-7000-8000-000000000001";
const DEF: SqlGridDef = { ...TEST_DEF, reorderField: "position" };
const EDIT: SqlEditRules = {
  fields: ["name", "note", "total", "status", "id", "position"],
};
const TRANSITIONS = {
  table: "transitions",
  from: "from_status",
  to: "to_status",
};

function edit(id: string, field: string, value: unknown, expected: unknown) {
  return { id, field, value, expected } as CellEdit;
}

function save(
  execute: SqlExecutor,
  edits: unknown,
  rules: SqlEditRules = EDIT,
): Promise<SaveEditsResult> {
  return sqlSaveEdits(execute, DEF.table, DEF, edits as CellEdit[], rules);
}

const WRITTEN_ROW = { id: A, name: "Hello" };
const WRITTEN = {
  code: null,
  params: null,
  failures: null,
  rows: [WRITTEN_ROW],
};

describe("saveEdits", () => {
  test("a list core refuses is refused before any SQL, by core's list checks", async () => {
    const { execute, sent } = recordingExecutor([WRITTEN]);
    const limited = { ...EDIT, editLimit: 1 };
    await expect(
      save(execute, { not: "a list" }, limited),
    ).rejects.toMatchObject({
      code: "invalid_value",
      params: { field: "edits" },
    });
    await expect(
      save(
        execute,
        [edit(A, "name", "a", "b"), edit(A, "note", "a", "b")],
        limited,
      ),
    ).rejects.toMatchObject({ code: "too_many_edits", params: { max: 1 } });
    await expect(
      save(execute, [edit("seven", "name", "a", "b")], limited),
    ).rejects.toMatchObject({ code: "invalid_value", params: { field: "id" } });
    await expect(
      save(execute, [edit(A, "name", "a\u0000", "b")], limited),
    ).rejects.toMatchObject({
      code: "invalid_value",
      params: { field: "edits" },
    });
    expect(sent).toHaveLength(0);
  });

  test("no edits is a save that touches nothing", async () => {
    const { execute, sent } = recordingExecutor([WRITTEN]);
    expect(await save(execute, [])).toEqual({ saved: true, rows: [] });
    expect(sent).toHaveLength(0);
  });

  test("the authorize hook sees every save and every move once core has read it, and its refusal writes nothing", async () => {
    const seen: SqlWrite[] = [];
    const sent: SqlQuery[] = [];
    const execute: SqlExecutor = async () => {
      sent.push({ text: "", values: [] });
      return [];
    };
    const authorize = (write: SqlWrite) => {
      seen.push(write);
      return { code: "not_yours", params: {} };
    };
    await expect(
      save(execute, [edit(A.toUpperCase(), "name", "x", "y")], {
        ...EDIT,
        authorize,
      }),
    ).rejects.toMatchObject({ code: "not_yours" });
    await expect(
      sqlMoveRow(
        execute,
        DEF.table,
        DEF,
        {
          key: A,
          lane: "done",
          after: null,
          before: null,
          writes: [{ id: A, expected: 1, rank: 1, lane: "done" }],
        },
        { authorize },
      ),
    ).rejects.toMatchObject({ code: "not_yours" });
    await expect(
      sqlMoveRow(
        execute,
        DEF.table,
        DEF,
        {
          key: A,
          after: null,
          before: null,
          writes: [{ id: A, expected: 1, rank: 2 }],
        },
        { authorize },
      ),
    ).rejects.toMatchObject({ code: "not_yours" });
    expect(seen).toEqual([
      { type: "edits", edits: [edit(A, "name", "x", "y")] },
      {
        type: "move",
        writes: [{ id: A, expected: 1, rank: 1, lane: "done" }],
      },
      { type: "move", writes: [{ id: A, expected: 1, rank: 2 }] },
    ]);
    expect(sent).toHaveLength(0);
  });
});

describe("the edit statement", () => {
  const sql = buildEditSql(DEF, [edit(A, "name", "x", "y")], {
    fields: EDIT.fields,
    transitions: TRANSITIONS,
  }).text;

  test("the key and the manual-order field are never written, even when listed", () => {
    expect(sql).toContain("\"name\" = CASE WHEN r.vals ? 'name'");
    expect(sql).not.toContain('"id" = CASE WHEN r.vals');
    expect(sql).not.toContain('"position" = CASE WHEN r.vals');
  });

  test("each cell's value is checked by core's cell checks, with their codes", () => {
    for (const check of listCellChecks(
      DEF.fields.find((field) => field.key === "note")!,
    )) {
      expect(sql).toContain(`'${check.code}'`);
    }
    expect(sql).toContain("'required'");
    expect(sql).toContain("'not_editable'");
    for (const check of EDIT_CHECKS.filter((item) => item.code !== null)) {
      expect(sql).toContain(`'${check.code}'`);
    }
  });
});
