import { ORDER_DIGITS, type GridRow } from "@kikstart/filter-grid";
import type { ReorderBody } from "@/lib/grid-protocol";
import type { SqlExecutor } from "@/server/grid/query-runner";
import {
  buildRowSql,
  buildRowsSql,
  QueryRejected,
  type SqlQuery,
} from "@/server/grid/sql-builder";

import { ORDERS_LANE_FIELD } from "./orders-grid-def";
import { ORDERS_SERVER_DEF } from "./orders-server-def";

const SPREAD_WIDTH = 2;

// Rounds to the digits a double prints back exactly, so the float8 the page reads is the value stored and a keyset cursor lands on its row.
function roundRank(value: string): string {
  return `(CASE WHEN ${value} = 0 THEN 0 ELSE round(${value}, ${ORDER_DIGITS - 1} - floor(log(abs(${value})))::int) END)`;
}

// One statement locks the anchor, reads its neighbour in the whole table from the rank index and writes the halfway rank to the moved row; when no value fits, the rows packed around the gap are spread out with the moved row among them.
export function buildRankMoveSql(table: string, move: ReorderBody): SqlQuery {
  const anchorId = move.after ?? move.before;
  if (anchorId === null) {
    throw new QueryRejected("invalid_value", "invalid_value", { field: "id" });
  }
  const down = move.after !== null;
  const beyond = down ? ">" : "<";
  const direction = down ? "ASC" : "DESC";
  const end = down ? "floor(a.v) + 1" : "ceil(a.v) - 1";
  const flag = down ? 1 : -1;
  const text = `WITH a AS (
  SELECT rank AS v, id AS k FROM ${table}
  WHERE id = $2::uuid
    AND EXISTS (SELECT 1 FROM ${table} WHERE id = $1::uuid)
  FOR UPDATE
), n AS (
  SELECT t.rank AS v FROM ${table} t, a
  WHERE (t.rank, t.id) ${beyond} (a.v, a.k) AND t.id <> $1::uuid
  ORDER BY t.rank ${direction}, t.id ${direction} LIMIT 1
), gap AS (
  SELECT a.v AS anchor, a.k AS anchor_key, n.v AS neighbour,
    CASE WHEN n.v IS NULL THEN ${end} ELSE ${roundRank("((a.v + n.v) * 0.5)")} END AS mid
  FROM a LEFT JOIN n ON true
), fit AS (
  SELECT *,
    neighbour IS NULL OR (mid > least(anchor, neighbour) AND mid < greatest(anchor, neighbour)) AS fits,
    floor(least(anchor, coalesce(neighbour, anchor))) AS low
  FROM gap
), packed AS (
  SELECT t.id AS target, t.rank AS v, t.id AS k, 0 AS flag
  FROM ${table} t, fit
  WHERE NOT fit.fits AND t.rank > fit.low AND t.rank < fit.low + ${SPREAD_WIDTH} AND t.id <> $1::uuid
  UNION ALL
  SELECT $1::uuid, fit.anchor, fit.anchor_key, ${flag} FROM fit WHERE NOT fit.fits
), spread AS (
  SELECT target, ${roundRank(`(fit.low + row_number() OVER (ORDER BY packed.v, packed.k, packed.flag) * ${SPREAD_WIDTH}::numeric / (count(*) OVER () + 1))`)} AS v
  FROM packed, fit
), changes AS (
  SELECT $1::uuid AS target, mid AS v FROM fit WHERE fits
  UNION ALL
  SELECT target, v FROM spread
)
UPDATE ${table} AS t SET rank = changes.v, updated_at = now() FROM changes
WHERE t.id = changes.target
RETURNING t.id`;
  return { text, values: [move.id, anchorId] };
}

export async function moveOrderRank(
  execute: SqlExecutor,
  move: ReorderBody,
): Promise<GridRow[]> {
  const changed = await execute<{ id: string }>(
    buildRankMoveSql(ORDERS_SERVER_DEF.table, move),
  );
  if (changed.length === 0) {
    return [];
  }
  return execute<GridRow>(
    buildRowsSql(
      ORDERS_SERVER_DEF,
      changed.map(({ id }) => id),
    ),
  );
}

export async function changeOrderStatus(
  execute: SqlExecutor,
  id: string,
  to: string,
): Promise<GridRow> {
  const updated = await execute<{ id: string }>({
    text: `UPDATE ${ORDERS_SERVER_DEF.table} t SET ${ORDERS_LANE_FIELD} = $2, updated_at = now()
           WHERE t.id = $1::uuid
             AND EXISTS (
               SELECT 1 FROM order_status_transitions x
               WHERE x.from_code = t.${ORDERS_LANE_FIELD} AND x.to_code = $2
             )
           RETURNING t.id`,
    values: [id, to],
  });
  if (updated.length === 0) {
    throw new QueryRejected("transition_refused", "transition_refused", { to });
  }
  const [row] = await execute<GridRow>(buildRowSql(ORDERS_SERVER_DEF, id));
  return row;
}
