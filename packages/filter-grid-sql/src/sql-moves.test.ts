import { describe, expect, test } from "bun:test";

import { SourceError } from "@kikstart/filter-grid";

import { TEST_DEF } from "./sql-def.fixture.ts";
import {
  buildMoveSql,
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
  held: true,
  allowed: true,
  rows: [{ id: A }],
};
const WRITES = [
  { id: A, expected: 3, rank: 1.5, lane: "done" },
  { id: B, expected: 1, rank: 1 },
];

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
  test("a move is one statement that locks its rows in key order, checks each expected rank and every step, and writes only when all hold", () => {
    const { text, values } = buildMoveSql(DEF, WRITES, TRANSITIONS);
    expect(text).toContain(
      "unnest($1::uuid[], $2::numeric[], $3::numeric[], $4::text[]) WITH ORDINALITY",
    );
    expect(text).toContain("ORDER BY t.id\n  FOR UPDATE");
    expect(text).toContain("l.r IS NOT DISTINCT FROM w.expected");
    expect(text).toContain("FROM steps x");
    expect(text).toContain("c.moved AND c.held AND c.allowed");
    expect(text).toContain(
      "w.rank IS DISTINCT FROM w.expected OR w.lane IS NOT NULL",
    );
    expect(text).not.toContain("div(");
    expect(text).not.toContain("round(");
    expect(values).toEqual([
      [A, B],
      ["3", "1"],
      ["1.5", "1"],
      ["done", null],
    ]);
  });

  test("without transitions a step may lead to any of the lane field's options", () => {
    const { text, values } = buildMoveSql(DEF, WRITES, null);
    expect(text).toContain("= ANY(");
    expect(values).toContainEqual(["open", "done"]);
  });

  test("a def with no rank column checks and writes the lane alone", () => {
    const { text, values } = buildMoveSql(
      TEST_DEF,
      [{ id: A, expected: null, rank: null, lane: "done" }],
      null,
    );
    expect(text).toContain("NULL::numeric AS r");
    expect(text).toContain("SET status = coalesce(w.lane, t.status::text)");
    expect(values.slice(0, 4)).toEqual([[A], [null], [null], ["done"]]);
  });

  test("the answer refuses a missing moved row, then a stale rank, then a step", () => {
    expect(
      refusalOf(() =>
        readMoveResult(
          { moved: false, held: false, allowed: false, rows: null },
          WRITES,
        ),
      ),
    ).toEqual({ code: "unknown_row", params: { id: A } });
    expect(
      refusalOf(() =>
        readMoveResult({ ...DONE, held: false, allowed: false }, WRITES),
      ),
    ).toEqual({ code: "move_conflict", params: {} });
    expect(
      refusalOf(() => readMoveResult({ ...DONE, allowed: false }, WRITES)),
    ).toEqual({ code: "transition_refused", params: { to: "done" } });
    expect(readMoveResult(DONE, WRITES)).toEqual([{ id: A }]);
  });

  test("transitions are read from the application's relation", () => {
    expect(buildTransitionsSql(TRANSITIONS).text).toBe(
      `SELECT x.from_status::text AS "from", x.to_status::text AS "to" FROM steps x`,
    );
  });

  test("the source lights up moves under edit and refuses a write list that cannot be one before asking", async () => {
    const { sent, source } = createMover(DONE);
    expect(
      await source.changeLane?.([
        { id: A.toUpperCase(), expected: 1, rank: 1, lane: "done" },
      ]),
    ).toEqual([{ id: A }]);
    expect(sent[0].values[0]).toEqual([A]);
    await expect(
      source.changeLane?.([{ id: "nope", expected: 1, rank: 1, lane: "done" }]),
    ).rejects.toMatchObject({ code: "unknown_row" });
    await expect(
      source.reorderRow?.([
        { id: A, expected: 1, rank: 2 },
        { id: "nope", expected: 1, rank: 1 },
      ]),
    ).rejects.toMatchObject({ code: "move_conflict" });
    await expect(source.reorderRow?.([])).rejects.toMatchObject({
      code: "invalid_value",
    });
    expect(sent).toHaveLength(1);
    expect(await source.transitions?.(new AbortController().signal)).toEqual([
      ["open", "done"],
      ["done", "open"],
    ]);
  });

  test("a stale expected rank comes back as move_conflict from the one statement", async () => {
    const { sent, source } = createMover({
      moved: true,
      held: false,
      allowed: true,
      rows: null,
    });
    await expect(source.reorderRow?.(WRITES)).rejects.toMatchObject({
      code: "move_conflict",
    });
    expect(sent).toHaveLength(1);
  });

  test("without edit the source offers no moves", () => {
    const execute: SqlExecutor = async () => [];
    const source = createSqlSource(DEF, execute);
    expect(source.changeLane).toBeUndefined();
    expect(source.reorderRow).toBeUndefined();
    expect(source.transitions).toBeUndefined();
  });
});
