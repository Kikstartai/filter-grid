import { describe, expect, test } from "bun:test";

import {
  EDIT_CHECKS,
  listCellChecks,
  type CellEdit,
  type SaveEditsResult,
} from "@kikstart/filter-grid";

import { recordingExecutor, TEST_DEF } from "./sql-def.fixture.ts";
import type { SqlGridDef } from "./sql-def.ts";
import { buildEditSql } from "./sql-edits.ts";
import {
  createSqlSource,
  type SqlEditOptions,
  type SqlExecutor,
} from "./sql-source.ts";
import type { SqlWrite } from "./sql-write.ts";
import type { SqlQuery } from "./sql.ts";

const A = "018f4b5e-0000-7000-8000-000000000001";
const DEF: SqlGridDef = { ...TEST_DEF, reorderField: "position" };
const EDIT: SqlEditOptions = {
  fields: ["name", "note", "total", "status", "id", "position"],
};
const TRANSITIONS = {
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

function createSaver(answer: object, options: SqlEditOptions = EDIT): Saver {
  const { execute, sent } = recordingExecutor([answer]);
  const { saveEdits } = createSqlSource(DEF, execute, { edit: options });
  const save = async (edits: unknown) =>
    (await saveEdits?.(edits as CellEdit[])) as SaveEditsResult;
  return { sent, save };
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
    const { sent, save } = createSaver(WRITTEN, { ...EDIT, editLimit: 1 });
    await expect(save({ not: "a list" })).rejects.toMatchObject({
      code: "invalid_value",
      params: { field: "edits" },
    });
    await expect(
      save([edit(A, "name", "a", "b"), edit(A, "note", "a", "b")]),
    ).rejects.toMatchObject({ code: "too_many_edits", params: { max: 1 } });
    await expect(save([edit("seven", "name", "a", "b")])).rejects.toMatchObject(
      { code: "invalid_value", params: { field: "id" } },
    );
    await expect(save([edit(A, "name", "a\u0000", "b")])).rejects.toMatchObject(
      { code: "invalid_value", params: { field: "edits" } },
    );
    expect(sent).toHaveLength(0);
  });

  test("no edits is a save that touches nothing", async () => {
    const { sent, save } = createSaver(WRITTEN);
    expect(await save([])).toEqual({ saved: true, rows: [] });
    expect(sent).toHaveLength(0);
  });

  test("the authorize hook sees every save and every move once core has read it, and its refusal writes nothing", async () => {
    const seen: SqlWrite[] = [];
    const sent: SqlQuery[] = [];
    const execute: SqlExecutor = async () => {
      sent.push({ text: "", values: [] });
      return [];
    };
    const source = createSqlSource(DEF, execute, {
      edit: {
        ...EDIT,
        authorize: (write) => {
          seen.push(write);
          return { code: "not_yours", params: {} };
        },
      },
    });
    await expect(
      source.saveEdits?.([edit(A.toUpperCase(), "name", "x", "y")]),
    ).rejects.toMatchObject({ code: "not_yours" });
    await expect(
      source.changeLane?.([{ id: A, expected: 1, rank: 1, lane: "done" }]),
    ).rejects.toMatchObject({ code: "not_yours" });
    await expect(
      source.reorderRow?.([{ id: A, expected: 1, rank: 2 }]),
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
