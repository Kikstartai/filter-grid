import { describe, expect, test } from "bun:test";

import { SourceError } from "@kikstart/filter-grid";

import { TEST_DEF } from "./sql-def.fixture.ts";
import {
  buildChangeLaneSql,
  buildReorderSql,
  buildTransitionsSql,
  readMoveResult,
  type MoveResultRow,
} from "./sql-moves.ts";
import { createSqlSource, type SqlExecutor } from "./sql-source.ts";
import type { SqlQuery } from "./sql.ts";

const A = "018f4b5e-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const DEF = { ...TEST_DEF, reorderField: "position" };
const TRANSITIONS = { relation: "steps", from: "from_status", to: "to_status" };
const DONE: MoveResultRow = {
  moved: true,
  anchored: true,
  allowed: true,
  rows: [{ id: A }],
};

function refusalOf(run: () => unknown): { code: string; params: unknown } {
  try {
    run();
  } catch (error) {
    if (error instanceof SourceError) {
      return { code: error.code, params: error.params };
    }
    throw error;
  }
  throw new Error("no refusal");
}

function createMover(answer: MoveResultRow) {
  const sent: SqlQuery[] = [];
  const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
    sent.push(sql);
    return [answer] as T[];
  };
  const source = createSqlSource(DEF, execute, { edit: { fields: [] } });
  return { sent, source };
}

describe("board moves in SQL", () => {
  test("a lane change is one statement that locks the row, checks the step and writes", () => {
    const { text, values } = buildChangeLaneSql(DEF, A, "done", TRANSITIONS);
    expect(text.startsWith("WITH locked AS (")).toBe(true);
    expect(text).toContain("FOR UPDATE");
    expect(text).toContain("FROM steps x");
    expect(text).toContain("WHERE t.id = l.k AND c.allowed");
    expect(values).toEqual([A, "done"]);
  });

  test("without transitions a step may lead to any of the lane field's options", () => {
    const { text, values } = buildChangeLaneSql(DEF, A, "done", null);
    expect(text).toContain("= ANY(");
    expect(values).toContainEqual(["open", "done"]);
  });

  test("a reorder locks both rows in key order and spreads at the scale core uses", () => {
    const { text, values } = buildReorderSql(
      DEF,
      { id: A, index: 1, after: B, before: null },
      null,
    );
    expect(text).toContain("ORDER BY t.id\n  FOR UPDATE");
    expect(text).toContain("div(2 * (row_number()");
    expect(text).toContain(`1${"0".repeat(20)}::numeric`);
    expect(text).not.toContain("status = CASE");
    expect(values).toEqual([A, B]);
  });

  test("a reorder into another lane writes the lane on the moved row alone", () => {
    const { text } = buildReorderSql(
      DEF,
      { id: A, index: 0, after: null, before: B, lane: "done" },
      TRANSITIONS,
    );
    expect(text).toContain(
      "status = CASE WHEN t.id = $1::uuid THEN $3 ELSE t.status END",
    );
    expect(text).toContain("FROM steps x");
  });

  test("a move with no anchor, or anchored on itself, is an invalid id", () => {
    expect(
      refusalOf(() =>
        buildReorderSql(
          DEF,
          { id: A, index: 0, after: null, before: null },
          null,
        ),
      ),
    ).toEqual({ code: "invalid_value", params: { field: "id" } });
    expect(
      refusalOf(() =>
        buildReorderSql(DEF, { id: A, index: 0, after: A, before: null }, null),
      ),
    ).toEqual({ code: "invalid_value", params: { field: "id" } });
  });

  test("the answer refuses a missing row, then a missing anchor, then a step", () => {
    expect(
      refusalOf(() =>
        readMoveResult(
          { moved: false, anchored: false, allowed: false, rows: null },
          A,
          "done",
        ),
      ),
    ).toEqual({ code: "unknown_row", params: { id: A } });
    expect(
      refusalOf(() =>
        readMoveResult({ ...DONE, anchored: false, allowed: false }, A, "done"),
      ),
    ).toEqual({ code: "move_conflict", params: {} });
    expect(
      refusalOf(() => readMoveResult({ ...DONE, allowed: false }, A, "done")),
    ).toEqual({ code: "transition_refused", params: { to: "done" } });
    expect(readMoveResult(DONE, A, "done")).toEqual([{ id: A }]);
  });

  test("transitions are read from the application's relation", () => {
    expect(buildTransitionsSql(TRANSITIONS).text).toBe(
      `SELECT x.from_status::text AS "from", x.to_status::text AS "to" FROM steps x`,
    );
  });

  test("the source lights up moves under edit and refuses an id that is no key before asking", async () => {
    const { sent, source } = createMover(DONE);
    expect(await source.changeLane?.(A.toUpperCase(), "done")).toEqual({
      id: A,
    });
    expect(sent[0].values[0]).toBe(A);
    await expect(source.changeLane?.("nope", "done")).rejects.toMatchObject({
      code: "unknown_row",
    });
    await expect(
      source.reorderRow?.({ id: A, index: 0, after: "nope", before: null }),
    ).rejects.toMatchObject({ code: "move_conflict" });
    expect(sent).toHaveLength(1);
    expect(await source.transitions?.(new AbortController().signal)).toEqual([
      ["open", "done"],
      ["done", "open"],
    ]);
  });

  test("without edit the source offers no moves", () => {
    const execute: SqlExecutor = async () => [];
    const source = createSqlSource(DEF, execute);
    expect(source.changeLane).toBeUndefined();
    expect(source.reorderRow).toBeUndefined();
    expect(source.transitions).toBeUndefined();
  });
});
