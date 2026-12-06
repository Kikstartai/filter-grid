import { describe, expect, test } from "bun:test";

import { MOVE_CHECKS, SourceError } from "@kikstart/filter-grid";

import { TEST_DEF } from "./sql-def.fixture.ts";
import {
  buildMoveSql,
  buildTransitionsSql,
  printMoveFunctionSql,
  readMoveResult,
  type MoveResultRow,
} from "./sql-moves.ts";
import { createSqlSource, type SqlExecutor } from "./sql-source.ts";
import type { SqlQuery } from "./sql.ts";

const A = "018f4b5e-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const DEF = { ...TEST_DEF, reorderField: "position" };
const TRANSITIONS = { relation: "steps", from: "from_status", to: "to_status" };
const DONE: MoveResultRow = { code: null, params: null, rows: [{ id: A }] };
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
  test("a move is one statement over the list as JSON that locks its rows in key order once the list holds, and writes only the rows it changes when every check holds", () => {
    const { text, values } = buildMoveSql(DEF, WRITES, TRANSITIONS);
    expect(values).toEqual([JSON.stringify(WRITES)]);
    expect(text).toContain("SELECT $1::jsonb AS v");
    expect(text).toContain(
      "AND (SELECT s.failed FROM shape s) IS NULL\n  ORDER BY t.id\n  FOR UPDATE OF t",
    );
    expect(text).toContain("f.held_rank IS DISTINCT FROM f.expected");
    expect(text).toContain('FROM "steps" x');
    expect(text).toContain(
      "k.rank IS DISTINCT FROM k.expected OR k.lane IS NOT NULL",
    );
    expect(text).toContain("w.rank::float8::numeric = w.rank");
    expect(text).not.toContain("div(");
    expect(text).not.toContain("round(");
  });

  test("every check of core's is printed, in core's order, with its code", () => {
    const { text } = buildMoveSql(DEF, WRITES, TRANSITIONS);
    MOVE_CHECKS.forEach((check, at) => {
      expect(text).toContain(`WHEN ${at} THEN '${check.code}'`);
    });
  });

  test("without transitions a step leads from one of the lane field's options to another", () => {
    const { text } = buildMoveSql(DEF, WRITES, null);
    expect(text).toContain(
      "f.held_lane = ANY(ARRAY['open', 'done']::text[]) AND f.lane = ANY(ARRAY['open', 'done']::text[])",
    );
  });

  test("a def with no rank column checks no rank and writes the lane alone", () => {
    const { text } = buildMoveSql(TEST_DEF, [], null);
    expect(text).toContain("NULL::numeric AS rank");
    expect(text).not.toContain("held_rank IS DISTINCT FROM");
    expect(text).toContain('SET "status" = coalesce(k.lane, t.status::text)');
  });

  test("a lane is written in its column's own type, so a lane column that is not text takes the move", () => {
    const def = {
      ...TEST_DEF,
      fields: TEST_DEF.fields.map((field) =>
        field.key === "status" ? { ...field, type: "integer" as const } : field,
      ),
    };
    expect(buildMoveSql(def, [], null).text).toContain(
      'SET "status" = (coalesce(k.lane, t.status::text))::bigint',
    );
  });

  test("a key the database cannot cast is matched by core's pattern first, and a def with no key moves cannot use is unsupported", () => {
    expect(buildMoveSql(DEF, [], null).text).toContain(
      "CASE WHEN w.id ~* '^[0-9a-f]{8}-",
    );
    expect(buildMoveSql({ ...DEF, key: "number" }, [], null).text).toContain(
      "CASE WHEN w.id ~ '^-?[0-9]{1,15}$' THEN w.id::bigint END",
    );
    expect(
      refusalOf(() => buildMoveSql({ ...DEF, key: "total" }, [], null)),
    ).toEqual({ code: "unsupported", params: { feature: "moves" } });
  });

  test("the answer refuses with the code and params the statement gave, and otherwise answers the rows it wrote", () => {
    expect(
      refusalOf(() =>
        readMoveResult({
          code: "transition_refused",
          params: { to: "done" },
          rows: null,
        }),
      ),
    ).toEqual({ code: "transition_refused", params: { to: "done" } });
    expect(readMoveResult(DONE)).toEqual([{ id: A }]);
    expect(readMoveResult({ ...DONE, rows: null })).toEqual([]);
  });

  test("the move function runs the same statement, raises a refusal and answers the changed rows of the relation it returns", () => {
    const sql = printMoveFunctionSql(DEF, {
      name: "move_rows",
      returns: "rows_grid",
      schema: "public",
      transitions: TRANSITIONS,
      roles: ["web"],
    });
    const statement = buildMoveSql(DEF, WRITES, TRANSITIONS).text;
    const shared = statement.slice(
      0,
      statement.lastIndexOf("SELECT CASE v.failed"),
    );
    expect(sql).toContain(shared);
    expect(sql).toContain(
      'CREATE OR REPLACE FUNCTION "move_rows"(writes jsonb)\nRETURNS SETOF "rows_grid"\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = "public", pg_temp',
    );
    expect(sql).toContain("INTO refused_code, refused_params, written_keys");
    expect(sql).toContain(
      "RAISE EXCEPTION USING MESSAGE = refused_code, DETAIL = refused_params::text",
    );
    expect(sql).toContain(
      'RETURN QUERY SELECT g.* FROM "rows_grid" g WHERE g.id = ANY(written_keys)',
    );
    expect(sql).toContain(
      'REVOKE ALL ON FUNCTION "move_rows"(jsonb) FROM PUBLIC;',
    );
    expect(sql).toContain(
      'GRANT EXECUTE ON FUNCTION "move_rows"(jsonb) TO "web";',
    );
  });

  test("a lane option that would close the function's dollar quote picks another tag", () => {
    const quoted = {
      ...DEF,
      fields: DEF.fields.map((field) =>
        field.key === "status"
          ? { ...field, options: [{ value: "$function$", label: "x" }] }
          : field,
      ),
    };
    const sql = printMoveFunctionSql(quoted, {
      name: "move_rows",
      returns: "rows_grid",
      schema: "public",
      transitions: null,
      roles: [],
    });
    expect(sql).toContain("pg_temp AS $function1$\n");
    expect(sql).toContain("END\n$function1$;");
  });

  test("transitions are read from the application's relation", () => {
    expect(buildTransitionsSql(TRANSITIONS).text).toBe(
      `SELECT x.from_status::text AS "from", x.to_status::text AS "to" FROM \"steps\" x`,
    );
  });

  test("the source lights up moves under edit, sends the list core read and refuses with the statement's answer", async () => {
    const { sent, source } = createMover(DONE);
    const given = [{ id: A.toUpperCase(), expected: 1, rank: 1, lane: "done" }];
    expect(await source.changeLane?.(given)).toEqual([{ id: A }]);
    expect(sent[0].values).toEqual([
      JSON.stringify([{ id: A, expected: 1, rank: 1, lane: "done" }]),
    ]);
    expect(await source.transitions?.(new AbortController().signal)).toEqual([
      ["open", "done"],
      ["done", "open"],
    ]);
    const refused = createMover({
      code: "move_conflict",
      params: {},
      rows: null,
    });
    await expect(refused.source.reorderRow?.(WRITES)).rejects.toMatchObject({
      code: "move_conflict",
    });
    expect(refused.sent).toHaveLength(1);
  });

  test("without edit the source offers no moves", () => {
    const execute: SqlExecutor = async () => [];
    const source = createSqlSource(DEF, execute);
    expect(source.changeLane).toBeUndefined();
    expect(source.reorderRow).toBeUndefined();
    expect(source.transitions).toBeUndefined();
  });
});
