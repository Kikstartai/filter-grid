import {
  getField,
  getLaneField,
  resolveKeyField,
  SourceError,
  type BaseFieldDef,
  type GridRow,
  type MoveWrite,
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
  held: boolean;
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

function toRankText(rank: number | null): string | null {
  return rank === null ? null : String(rank);
}

// One statement: it locks every written row in key order, checks that each still holds the rank the browser read and that every lane step is allowed, and writes only when all of it holds; the ranks are core's, so no arithmetic runs here.
export function buildMoveSql(
  def: SqlGridDef,
  writes: MoveWrite[],
  transitions: SqlTransitions | null,
): SqlQuery {
  const key = requireKey(def);
  const lane = getLaneField(def);
  const table = identifier(def.relation);
  const keyColumn = identifier(key.key);
  const rankColumn =
    def.reorderField === undefined ? null : identifier(def.reorderField);
  const laneColumn = lane ? identifier(lane.key) : null;
  const params = new Params();
  const ids = params.addList(
    writes.map((write) => write.id),
    key,
  );
  const expected = params.addCastList(
    writes.map((write) => toRankText(write.expected)),
    "numeric",
  );
  const ranks = params.addCastList(
    writes.map((write) => toRankText(write.rank)),
    "numeric",
  );
  const lanes = params.addCastList(
    writes.map((write) => write.lane ?? null),
    "text",
  );
  const rankRead = rankColumn === null ? "NULL::numeric" : `t.${rankColumn}`;
  const laneRead = laneColumn === null ? "NULL::text" : `t.${laneColumn}::text`;
  const allowed =
    lane === null
      ? "true"
      : allowedStep(lane, "l.lane", "w.lane", transitions, params);
  const sets = [
    ...(rankColumn === null ? [] : [`${rankColumn} = w.rank`]),
    ...(laneColumn === null
      ? []
      : [`${laneColumn} = coalesce(w.lane, t.${laneColumn}::text)`]),
  ];
  const text = `WITH w AS (
  SELECT * FROM unnest(${ids}, ${expected}, ${ranks}, ${lanes}) WITH ORDINALITY AS w(k, expected, rank, lane, at)
), locked AS (
  SELECT t.${keyColumn} AS k, ${rankRead} AS r, ${laneRead} AS lane FROM ${table} t
  WHERE t.${keyColumn} = ANY(${ids})
  ORDER BY t.${keyColumn}
  FOR UPDATE
), checked AS (
  SELECT
    EXISTS (SELECT 1 FROM locked l JOIN w ON w.k = l.k WHERE w.at = 1) AS moved,
    (SELECT count(*) FROM locked l JOIN w ON w.k = l.k WHERE ${rankColumn === null ? "true" : "l.r IS NOT DISTINCT FROM w.expected"}) = (SELECT count(*) FROM w) AS held,
    NOT EXISTS (SELECT 1 FROM locked l JOIN w ON w.k = l.k WHERE w.lane IS NOT NULL AND NOT ${allowed}) AS allowed
), written AS (
  UPDATE ${table} AS t SET ${sets.join(", ")}
  FROM w, checked c
  WHERE t.${keyColumn} = w.k AND c.moved AND c.held AND c.allowed
    AND (w.rank IS DISTINCT FROM w.expected OR w.lane IS NOT NULL)
  RETURNING t.*
)
SELECT c.moved, c.held, c.allowed,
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
  writes: MoveWrite[],
): GridRow[] {
  const [first] = writes;
  if (!result?.moved) {
    throw new SourceError("unknown_row", { id: first.id });
  }
  if (!result.held) {
    throw new SourceError("move_conflict");
  }
  if (!result.allowed) {
    const to = writes.find((write) => write.lane !== undefined)?.lane ?? "";
    throw new SourceError("transition_refused", { to });
  }
  return result.rows ?? [];
}
