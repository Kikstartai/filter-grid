import { describe, expect, test } from "bun:test";

import {
  defaultQuery,
  listAllTransitions,
  SourceError,
} from "@kikstart/filter-grid";
import { MOVE_CHECKS } from "@/lib/grid-query";

import { recordingExecutor, TEST_DEF } from "./sql-def.fixture";
import {
  buildMoveSql,
  printMoveFunctionSql,
  type MoveResultRow,
} from "./sql-moves";
import { sqlLanes } from "./sql-reads";
import { sqlMoveRow } from "./sql-writes";

const A = "018f4b5e-0000-7000-8000-000000000001";
const B = "018f4b5e-0000-7000-8000-000000000002";
const DEF = { ...TEST_DEF, reorderField: "position" };
const TRANSITIONS = { table: "steps", from: "from_status", to: "to_status" };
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

  test("a move sends the list core read, transitions default to the lane field's options, and a refusal is the statement's answer", async () => {
    const { execute, sent } = recordingExecutor([DONE]);
    const given = [{ id: A.toUpperCase(), expected: 1, rank: 1, lane: "done" }];
    expect(
      await sqlMoveRow(execute, DEF.table, DEF, {
        key: A.toUpperCase(),
        lane: "done",
        after: null,
        before: null,
        writes: given,
      }),
    ).toEqual([{ id: A }]);
    expect(sent[0].values).toEqual([
      JSON.stringify([{ id: A, expected: 1, rank: 1, lane: "done" }]),
    ]);
    const answer = await sqlLanes(
      execute,
      DEF.table,
      DEF,
      {},
      {
        ...defaultQuery(DEF),
        lanes: [],
        limit: 0,
        want: { transitions: true },
      },
      new AbortController().signal,
    );
    expect(answer.transitions).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(listAllTransitions(DEF)).toEqual([
      ["open", "done"],
      ["done", "open"],
    ]);
    const refused = recordingExecutor([
      { code: "move_conflict", params: {}, rows: null },
    ]);
    await expect(
      sqlMoveRow(refused.execute, DEF.table, DEF, {
        key: WRITES[0].id,
        lane: "done",
        after: null,
        before: null,
        writes: WRITES,
      }),
    ).rejects.toMatchObject({
      code: "move_conflict",
    });
    expect(refused.sent).toHaveLength(1);
  });
});
