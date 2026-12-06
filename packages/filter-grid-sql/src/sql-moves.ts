import {
  getField,
  getLaneField,
  holdsText,
  ORDER_DIGITS,
  resolveKeyField,
  SourceError,
  SPREAD_SCALE,
  type BaseFieldDef,
  type GridRow,
  type RowMove,
} from "@kikstart/filter-grid";

import { identifier, Params, selectList, type SqlQuery } from "./sql.ts";
import type { SqlGridDef } from "./sql-def.ts";

export interface SqlTransitions {
  relation: string;
  from: string;
  to: string;
}

export interface MoveResultRow {
  moved: boolean;
  anchored: boolean;
  allowed: boolean;
  rows: GridRow[] | null;
}

function requireKey(def: SqlGridDef): BaseFieldDef {
  const key = getField(def, resolveKeyField(def));
  if (!key) {
    throw new SourceError("unknown_field", { field: resolveKeyField(def) });
  }
  return key;
}

function requireLane(def: SqlGridDef): BaseFieldDef {
  const lane = getLaneField(def);
  if (!lane) {
    throw new SourceError("unsupported");
  }
  return lane;
}

function orderedKey(key: BaseFieldDef, expression: string): string {
  return holdsText(key) ? `${expression} COLLATE pg_c_utf8` : expression;
}

// Rounded to the digits a double prints back exactly, half away from zero as core rounds, so the rank the page reads is the rank stored.
function roundRank(expression: string): string {
  return `CASE WHEN (${expression}) = 0 THEN 0 ELSE round(${expression}, ${ORDER_DIGITS - 1} - floor(log(abs(${expression})))::int) END`;
}

// A step is allowed when the transitions hold it, or when the application keeps none, when it leads to one of the lane field's options; staying in the lane is no step.
function allowedStep(
  lane: BaseFieldDef,
  current: string,
  to: string,
  transitions: SqlTransitions | null,
  params: Params,
): string {
  if (transitions === null) {
    const options = (lane.options ?? []).map((option) => option.value);
    return `(${current} = ${to} OR ${to} = ANY(${params.addTextList(options)}))`;
  }
  const relation = identifier(transitions.relation);
  const before = identifier(transitions.from);
  const after = identifier(transitions.to);
  return `(${current} = ${to} OR EXISTS (SELECT 1 FROM ${relation} x WHERE x.${before}::text = ${current} AND x.${after}::text = ${to}))`;
}

// One statement: it locks the row, checks the step in the same snapshot and writes only when the row exists and the step is allowed.
export function buildChangeLaneSql(
  def: SqlGridDef,
  id: string,
  to: string,
  transitions: SqlTransitions | null,
): SqlQuery {
  const key = requireKey(def);
  const lane = requireLane(def);
  const table = identifier(def.relation);
  const keyColumn = identifier(key.key);
  const laneColumn = identifier(lane.key);
  const params = new Params();
  const target = params.add(id, key);
  const next = params.addText(to);
  const allowed = allowedStep(
    lane,
    "l.lane",
    `${next}::text`,
    transitions,
    params,
  );
  const text = `WITH locked AS (
  SELECT t.${keyColumn} AS k, t.${laneColumn}::text AS lane FROM ${table} t
  WHERE t.${keyColumn} = ${target}
  FOR UPDATE
), checked AS (
  SELECT ${allowed} AS allowed FROM locked l
), written AS (
  UPDATE ${table} AS t SET ${laneColumn} = ${next}
  FROM locked l, checked c
  WHERE t.${keyColumn} = l.k AND c.allowed
  RETURNING t.*
)
SELECT EXISTS (SELECT 1 FROM locked) AS moved, true AS anchored,
  coalesce((SELECT allowed FROM checked), false) AS allowed,
  (SELECT json_agg(saved) FROM (SELECT ${selectList(def)} FROM written t) saved) AS rows`;
  return { text, values: params.values };
}

// One statement: it locks the moved row and the anchor in key order, reads the anchor's neighbour on the (rank, key) order, and writes core's midpoint, or with no room spreads the ranks from the lower rank's floor up two units, as core's reorderRows does.
export function buildReorderSql(
  def: SqlGridDef,
  move: RowMove,
  transitions: SqlTransitions | null,
): SqlQuery {
  const rankKey = def.reorderField;
  const anchorId = move.after ?? move.before;
  if (rankKey === undefined) {
    throw new SourceError("unsupported");
  }
  if (anchorId === null || anchorId === move.id) {
    throw new SourceError("invalid_value", { field: "id" });
  }
  const key = requireKey(def);
  const table = identifier(def.relation);
  const keyColumn = identifier(key.key);
  const rank = identifier(rankKey);
  const params = new Params();
  const moved = params.add(move.id, key);
  const anchor = params.add(anchorId, key);
  const down = move.after !== null;
  const beyond = down ? ">" : "<";
  const direction = down ? "ASC" : "DESC";
  const edge = down ? "floor(a.r) + 1" : "ceil(a.r) - 1";
  const tKey = orderedKey(key, `t.${keyColumn}`);
  const aKey = orderedKey(key, "a.k");
  const laneField = move.lane === undefined ? null : requireLane(def);
  const next = move.lane === undefined ? null : params.addText(move.lane);
  const allowed =
    laneField === null || next === null
      ? "true"
      : allowedStep(laneField, "m.lane", `${next}::text`, transitions, params);
  const laneRead =
    laneField === null ? "NULL::text" : `t.${identifier(laneField.key)}::text`;
  const laneSet =
    laneField === null || next === null
      ? ""
      : `, ${identifier(laneField.key)} = CASE WHEN t.${keyColumn} = ${moved} THEN ${next} ELSE t.${identifier(laneField.key)} END`;
  const scale = `1${"0".repeat(SPREAD_SCALE)}::numeric`;
  const unit = `0.${"0".repeat(SPREAD_SCALE - 1)}1`;
  const text = `WITH locked AS (
  SELECT t.${keyColumn} AS k, t.${rank} AS r, ${laneRead} AS lane FROM ${table} t
  WHERE t.${keyColumn} IN (${moved}, ${anchor})
  ORDER BY t.${keyColumn}
  FOR UPDATE
), m AS (
  SELECT * FROM locked WHERE k = ${moved}
), a AS (
  SELECT * FROM locked WHERE k = ${anchor}
), checked AS (
  SELECT EXISTS (SELECT 1 FROM m) AS moved, EXISTS (SELECT 1 FROM a) AS anchored,
    coalesce((SELECT ${allowed} FROM m), false) AS allowed
), ready AS (
  SELECT 1 FROM checked WHERE moved AND anchored AND allowed
), neighbour AS (
  SELECT t.${rank} AS r FROM ${table} t, a
  WHERE (t.${rank}, ${tKey}) ${beyond} (a.r, ${aKey}) AND t.${keyColumn} <> ${moved}
  ORDER BY t.${rank} ${direction}, ${tKey} ${direction}
  LIMIT 1
), placed AS (
  SELECT a.r AS ar, n.r AS nr,
    CASE WHEN n.r IS NULL THEN ${edge} ELSE ${roundRank("(a.r + n.r) * 0.5")} END AS mid
  FROM a LEFT JOIN neighbour n ON true
), fits AS (
  SELECT p.*, (p.nr IS NULL OR (p.mid > least(p.ar, p.nr) AND p.mid < greatest(p.ar, p.nr))) AS ok
  FROM placed p
), low AS (
  SELECT floor(least(f.ar, coalesce(f.nr, f.ar))) AS v FROM fits f WHERE NOT f.ok
), packed AS (
  SELECT t.${keyColumn} AS target, t.${rank} AS v, ${tKey} AS k, 0 AS flag
  FROM ${table} t, low
  WHERE t.${rank} >= low.v AND t.${rank} < low.v + 2 AND t.${keyColumn} <> ${moved}
  UNION ALL
  SELECT ${moved}, a.r, ${aKey}, ${down ? 1 : -1} FROM a, low
), stepped AS (
  SELECT p.target, low.v + div(2 * (row_number() OVER (ORDER BY p.v, p.k, p.flag))::numeric * ${scale}, (count(*) OVER () + 1)::numeric) * ${unit} AS raw
  FROM packed p, low
), spread AS (
  SELECT s.target, ${roundRank("s.raw")} AS v FROM stepped s
), updates AS (
  SELECT ${moved} AS target, f.mid AS v FROM fits f WHERE f.ok
  UNION ALL
  SELECT target, v FROM spread
), written AS (
  UPDATE ${table} AS t SET ${rank} = u.v${laneSet}
  FROM updates u, ready
  WHERE t.${keyColumn} = u.target
  RETURNING t.*
)
SELECT c.moved, c.anchored, c.allowed,
  (SELECT json_agg(saved) FROM (SELECT ${selectList(def)} FROM written t) saved) AS rows
FROM checked c`;
  return { text, values: params.values };
}

export function buildTransitionsSql(transitions: SqlTransitions): SqlQuery {
  return {
    text: `SELECT x.${identifier(transitions.from)}::text AS "from", x.${identifier(transitions.to)}::text AS "to" FROM ${identifier(transitions.relation)} x`,
    values: [],
  };
}

export function readMoveResult(
  result: MoveResultRow | undefined,
  id: string,
  to: string | undefined,
): GridRow[] {
  if (!result?.moved) {
    throw new SourceError("unknown_row", { id });
  }
  if (!result.anchored) {
    throw new SourceError("move_conflict");
  }
  if (!result.allowed) {
    throw new SourceError("transition_refused", { to: to ?? "" });
  }
  return result.rows ?? [];
}
