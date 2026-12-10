import {
  getField,
  getLaneField,
  getReorderField,
  MOVE_WRITES_MAX,
  resolveKeyField,
  resolveMoveKeyType,
  type MoveKeyType,
  SourceError,
  type BaseFieldDef,
  type GridRow,
  type ProblemParams,
} from "@kikstart/filter-grid";
import {
  MOVE_CHECKS,
  RANK_MAGNITUDE_MAX,
  RANK_MAGNITUDE_MIN,
  type MoveCheck,
  type MoveTest,
} from "@/lib/grid-query";

import {
  identifier,
  quoteName,
  selectList,
  SQL_CASTS,
  type SqlQuery,
} from "./sql";
import type { SqlGridDef } from "./sql-def";
import {
  literal,
  pickDollarQuote,
  printGrants,
  printKeyTest,
  printLaneStep,
  type SqlTransitions,
  type WriteFunctionOptions,
} from "./sql-write";

export interface MoveResultRow {
  code: string | null;
  params: ProblemParams | null;
  rows: GridRow[] | null;
}

interface MoveColumns {
  def: SqlGridDef;
  key: BaseFieldDef;
  keyType: MoveKeyType;
  rank: string | null;
  lane: BaseFieldDef | null;
  transitions: SqlTransitions | null;
}

interface PrintedTest {
  fails: string;
  value: string;
}

function readColumns(
  def: SqlGridDef,
  transitions: SqlTransitions | null,
): MoveColumns {
  const keyType = resolveMoveKeyType(def);
  const key = getField(def, resolveKeyField(def)) as BaseFieldDef;
  const lane = getLaneField(def);
  const rank = getReorderField(def)?.key ?? null;
  if (rank === null && lane === null) {
    throw new SourceError("unsupported", { feature: "moves" });
  }
  return { def, key, keyType, rank, lane, transitions };
}

function printMoveTest(test: MoveTest, columns: MoveColumns): PrintedTest {
  const none = "NULL::text";
  switch (test) {
    case "list":
      return {
        fails: `NOT (coalesce(jsonb_typeof((SELECT g.v FROM given g)) = 'array', false) AND count(*) BETWEEN 1 AND ${MOVE_WRITES_MAX} AND coalesce(bool_and(k.typed AND k.planned), false))`,
        value: none,
      };
    case "lane_field":
      return {
        fails:
          columns.lane === null
            ? "coalesce(bool_or(k.lane IS NOT NULL), false)"
            : "false",
        value: none,
      };
    case "first_key":
      return {
        fails: "coalesce(bool_or(k.at = 1 AND k.key IS NULL), false)",
        value: "max(k.id) FILTER (WHERE k.at = 1)",
      };
    case "keys":
      return {
        fails: "coalesce(bool_or(k.key IS NULL), false)",
        value: none,
      };
    case "repeated":
      return { fails: "count(DISTINCT k.key) <> count(*)", value: none };
    case "plan": {
      const spanned = "k.spread OR (k.at = 1 AND k.spreads)";
      const values = (pick: string) =>
        `${pick}(k.placed) FILTER (WHERE k.spread), ${pick}(k.rank) FILTER (WHERE ${spanned})`;
      return {
        fails: `(coalesce(bool_or(k.at > 1 AND k.lane IS NOT NULL), false) OR coalesce(bool_or(k.spread AND k.ranked_before > k.rank), false) OR coalesce(greatest(${values("max")}) >= floor(least(${values("min")})) + 2, false))`,
        value: none,
      };
    }
    case "first_row":
      return {
        fails: "coalesce(bool_or(f.at = 1 AND NOT f.present), false)",
        value: "max(f.key::text) FILTER (WHERE f.at = 1)",
      };
    case "held":
      return {
        fails: `coalesce(bool_or(NOT f.present${columns.rank === null ? "" : " OR f.held_rank IS DISTINCT FROM f.expected"}), false)`,
        value: none,
      };
    case "step": {
      if (columns.lane === null) {
        return { fails: "false", value: none };
      }
      const refused = `f.lane IS NOT NULL AND NOT ${printLaneStep(columns.lane, columns.transitions, "f.held_lane", "f.lane")}`;
      return {
        fails: `coalesce(bool_or(${refused}), false)`,
        value: `(array_agg(f.lane ORDER BY f.at) FILTER (WHERE ${refused}))[1]`,
      };
    }
    default: {
      const unknown: never = test;
      throw new Error(`unknown move test ${String(unknown)}`);
    }
  }
}

// One phase's checks in MOVE_CHECKS order, as aggregates over every write, so reading them reads (and locks) every row.
function printVerdict(
  columns: MoveColumns,
  phase: MoveCheck["phase"],
  from: string,
): string {
  const tests = MOVE_CHECKS.flatMap((check, at) =>
    check.phase === phase
      ? [{ at, ...printMoveTest(check.test, columns) }]
      : [],
  );
  const failed = tests.map((test) => `WHEN ${test.fails} THEN ${test.at}`);
  const value = tests.map((test) => `WHEN ${test.fails} THEN ${test.value}`);
  return `SELECT CASE ${failed.join(" ")} END AS failed, CASE ${value.join(" ")} END AS value FROM ${from}`;
}

function printRefusal(): { code: string; params: string } {
  const codes = MOVE_CHECKS.map(
    (check, at) => `WHEN ${at} THEN ${literal(check.code)}`,
  );
  const params = MOVE_CHECKS.map((check, at) => {
    const fixed = `${literal(JSON.stringify(check.params))}::jsonb`;
    const given =
      check.param === null
        ? ""
        : ` || jsonb_build_object(${literal(check.param)}, v.value)`;
    return `WHEN ${at} THEN ${fixed}${given}`;
  });
  return {
    code: `CASE v.failed ${codes.join(" ")} END`,
    params: `CASE v.failed ${params.join(" ")} END`,
  };
}

// The lane travels as text and is cast back to its column's type, as an edit casts it.
function printLaneSet(lane: BaseFieldDef): string {
  const cast = SQL_CASTS[lane.type];
  const value = `coalesce(k.lane, t.${identifier(lane.key)}::text)`;
  return `${quoteName(lane.key)} = ${cast === "text" ? value : `(${value})::${cast}`}`;
}

// The checks are MOVE_CHECKS printed in their order; every cast waits on the test that makes it safe, so any input is answered with a refusal and never a database error, and rows are locked only once the list itself holds.
function printMoveStatement(
  columns: MoveColumns,
  answer: string,
  into: string,
): string {
  const { def, key, rank, lane } = columns;
  const table = quoteName(def.table);
  const keyColumn = identifier(key.key);
  const rankColumn = rank === null ? null : identifier(rank);
  const laneColumn = lane === null ? null : identifier(lane.key);
  const refusal = printRefusal();
  const sets = [
    ...(rank === null ? [] : [`${quoteName(rank)} = k.rank`]),
    ...(lane === null ? [] : [printLaneSet(lane)]),
  ];
  return `WITH given AS (
  SELECT $1::jsonb AS v
), e AS (
  SELECT x.v, x.at FROM given g
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(g.v) = 'array' THEN g.v ELSE '[]'::jsonb END) WITH ORDINALITY AS x(v, at)
), w AS (
  SELECT e.at,
    CASE WHEN jsonb_typeof(e.v->'id') = 'string' THEN e.v->>'id' END AS id,
    CASE WHEN jsonb_typeof(e.v->'expected') = 'number' THEN (e.v->>'expected')::numeric END AS expected,
    CASE WHEN jsonb_typeof(e.v->'rank') = 'number' THEN (e.v->>'rank')::numeric END AS rank,
    CASE WHEN jsonb_typeof(e.v->'lane') = 'string' THEN e.v->>'lane' END AS lane,
    coalesce(jsonb_typeof(e.v) = 'object'
      AND jsonb_typeof(e.v->'id') = 'string'
      AND jsonb_typeof(e.v->'expected') IN ('null', 'number')
      AND jsonb_typeof(e.v->'rank') IN ('null', 'number')
      AND (e.v->'lane' IS NULL OR jsonb_typeof(e.v->'lane') = 'string'), false) AS typed
  FROM e
), c AS (
  SELECT w.*,
    CASE WHEN ${printKeyTest(columns.keyType, "w.id")} THEN w.id::${SQL_CASTS[key.type]} END AS key,
    CASE WHEN w.rank IS NULL THEN ${rank === null} WHEN w.rank = w.expected OR w.rank = 0 THEN true WHEN abs(w.rank) BETWEEN ${RANK_MAGNITUDE_MIN} AND ${RANK_MAGNITUDE_MAX} THEN w.rank::float8::numeric = w.rank ELSE false END AS planned,
    (w.at > 1 AND w.rank IS NOT NULL AND w.rank IS DISTINCT FROM w.expected) AS spread,
    coalesce(w.expected, 0) AS placed
  FROM w
), k AS (
  SELECT c.*, bool_or(c.spread) OVER () AS spreads,
    max(c.rank) FILTER (WHERE c.spread) OVER (ORDER BY c.placed RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW EXCLUDE GROUP) AS ranked_before
  FROM c
), shape AS (
  ${printVerdict(columns, "list", "k")}
), locked AS (
  SELECT t.${keyColumn} AS key, ${rankColumn === null ? "NULL::numeric" : `t.${rankColumn}`} AS rank, ${laneColumn === null ? "NULL::text" : `coalesce(t.${laneColumn}::text, '')`} AS lane
  FROM ${table} t
  WHERE t.${keyColumn} IN (SELECT k.key FROM k) AND (SELECT s.failed FROM shape s) IS NULL
  ORDER BY t.${keyColumn}
  FOR UPDATE OF t
), found AS (
  SELECT k.at, k.key, k.expected, k.lane, l.key IS NOT NULL AS present, l.rank AS held_rank, l.lane AS held_lane
  FROM k LEFT JOIN locked l ON l.key = k.key
), checked AS (
  ${printVerdict(columns, "rows", "found f")}
), verdict AS (
  SELECT coalesce(s.failed, c.failed) AS failed, CASE WHEN s.failed IS NULL THEN c.value ELSE s.value END AS value
  FROM shape s, checked c
), written AS (
  UPDATE ${table} AS t SET ${sets.join(", ")}
  FROM k, verdict v
  WHERE t.${keyColumn} = k.key AND v.failed IS NULL
    AND (k.rank IS DISTINCT FROM k.expected OR k.lane IS NOT NULL)
  RETURNING t.*
)
SELECT ${refusal.code} AS code, ${refusal.params} AS params, ${answer}${into}
FROM verdict v`;
}

export function buildMoveSql(
  def: SqlGridDef,
  given: unknown,
  transitions: SqlTransitions | null,
): SqlQuery {
  const columns = readColumns(def, transitions);
  return {
    text: printMoveStatement(
      columns,
      `(SELECT json_agg(saved) FROM (SELECT ${selectList(def)} FROM written t) saved) AS rows`,
      "",
    ),
    values: [JSON.stringify(given ?? null)],
  };
}

export function readMoveResult(result: MoveResultRow | undefined): GridRow[] {
  if (result?.code) {
    throw new SourceError(result.code, result.params ?? {});
  }
  return result?.rows ?? [];
}

// The same statement as a database function for a source that can only call one, such as PostgREST: it raises a refusal as its code with the params as JSON in the detail, and answers the changed rows of the table it returns.
export function printMoveFunctionSql(
  def: SqlGridDef,
  options: WriteFunctionOptions,
): string {
  const columns = readColumns(def, options.transitions);
  const name = quoteName(options.name);
  const returns = quoteName(options.returns);
  const keyColumn = identifier(columns.key.key);
  const statement = printMoveStatement(
    columns,
    `(SELECT array_agg(t.${keyColumn}) FROM written t) AS written`,
    "\n  INTO refused_code, refused_params, written_keys",
  );
  const quote = pickDollarQuote(statement);
  return `CREATE OR REPLACE FUNCTION ${name}(writes jsonb)
RETURNS SETOF ${returns}
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ${quoteName(options.schema)}, pg_temp AS ${quote}
DECLARE
  refused_code text;
  refused_params jsonb;
  written_keys ${SQL_CASTS[columns.key.type]}[];
BEGIN
${statement};
  IF refused_code IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = refused_code, DETAIL = refused_params::text;
  END IF;
  RETURN QUERY SELECT g.* FROM ${returns} g WHERE g.${keyColumn} = ANY(written_keys);
END
${quote};

${printGrants(name, options.roles)}`;
}

export function buildTransitionsSql(transitions: SqlTransitions): SqlQuery {
  return {
    text: `SELECT x.${identifier(transitions.from)}::text AS "from", x.${identifier(transitions.to)}::text AS "to" FROM ${quoteName(transitions.table)} x`,
    values: [],
  };
}
