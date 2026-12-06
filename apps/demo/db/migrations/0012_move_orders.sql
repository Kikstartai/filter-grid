-- Generated from ORDERS_SERVER_DEF by the SQL package (bun run db:write-functions): change the def or the SQL package and regenerate, never this file.
CREATE OR REPLACE FUNCTION "move_orders"(writes jsonb)
RETURNS SETOF "orders_grid"
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "public", pg_temp AS $function$
DECLARE
  refused_code text;
  refused_params jsonb;
  written_keys uuid[];
BEGIN
WITH given AS (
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
    CASE WHEN w.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN w.id::uuid END AS key,
    CASE WHEN w.rank IS NULL THEN false WHEN w.rank = w.expected OR w.rank = 0 THEN true WHEN abs(w.rank) BETWEEN 1e-307 AND 1e+308 THEN w.rank::float8::numeric = w.rank ELSE false END AS planned,
    (w.at > 1 AND w.rank IS NOT NULL AND w.rank IS DISTINCT FROM w.expected) AS spread,
    coalesce(w.expected, 0) AS placed
  FROM w
), k AS (
  SELECT c.*, bool_or(c.spread) OVER () AS spreads,
    max(c.rank) FILTER (WHERE c.spread) OVER (ORDER BY c.placed RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW EXCLUDE GROUP) AS ranked_before
  FROM c
), shape AS (
  SELECT CASE WHEN NOT (coalesce(jsonb_typeof((SELECT g.v FROM given g)) = 'array', false) AND count(*) BETWEEN 1 AND 1000 AND coalesce(bool_and(k.typed AND k.planned), false)) THEN 0 WHEN false THEN 1 WHEN coalesce(bool_or(k.at = 1 AND k.key IS NULL), false) THEN 2 WHEN coalesce(bool_or(k.key IS NULL), false) THEN 3 WHEN count(DISTINCT k.key) <> count(*) THEN 4 WHEN (coalesce(bool_or(k.at > 1 AND k.lane IS NOT NULL), false) OR coalesce(bool_or(k.spread AND k.ranked_before > k.rank), false) OR coalesce(greatest(max(k.placed) FILTER (WHERE k.spread), max(k.rank) FILTER (WHERE k.spread OR (k.at = 1 AND k.spreads))) >= floor(least(min(k.placed) FILTER (WHERE k.spread), min(k.rank) FILTER (WHERE k.spread OR (k.at = 1 AND k.spreads)))) + 2, false)) THEN 5 END AS failed, CASE WHEN NOT (coalesce(jsonb_typeof((SELECT g.v FROM given g)) = 'array', false) AND count(*) BETWEEN 1 AND 1000 AND coalesce(bool_and(k.typed AND k.planned), false)) THEN NULL::text WHEN false THEN NULL::text WHEN coalesce(bool_or(k.at = 1 AND k.key IS NULL), false) THEN max(k.id) FILTER (WHERE k.at = 1) WHEN coalesce(bool_or(k.key IS NULL), false) THEN NULL::text WHEN count(DISTINCT k.key) <> count(*) THEN NULL::text WHEN (coalesce(bool_or(k.at > 1 AND k.lane IS NOT NULL), false) OR coalesce(bool_or(k.spread AND k.ranked_before > k.rank), false) OR coalesce(greatest(max(k.placed) FILTER (WHERE k.spread), max(k.rank) FILTER (WHERE k.spread OR (k.at = 1 AND k.spreads))) >= floor(least(min(k.placed) FILTER (WHERE k.spread), min(k.rank) FILTER (WHERE k.spread OR (k.at = 1 AND k.spreads)))) + 2, false)) THEN NULL::text END AS value FROM k
), locked AS (
  SELECT t.id AS key, t.rank AS rank, coalesce(t.status_code::text, '') AS lane
  FROM "orders" t
  WHERE t.id IN (SELECT k.key FROM k) AND (SELECT s.failed FROM shape s) IS NULL
  ORDER BY t.id
  FOR UPDATE OF t
), found AS (
  SELECT k.at, k.key, k.expected, k.lane, l.key IS NOT NULL AS present, l.rank AS held_rank, l.lane AS held_lane
  FROM k LEFT JOIN locked l ON l.key = k.key
), checked AS (
  SELECT CASE WHEN coalesce(bool_or(f.at = 1 AND NOT f.present), false) THEN 6 WHEN coalesce(bool_or(NOT f.present OR f.held_rank IS DISTINCT FROM f.expected), false) THEN 7 WHEN coalesce(bool_or(f.lane IS NOT NULL AND NOT (f.held_lane = f.lane OR EXISTS (SELECT 1 FROM "order_status_transitions" x WHERE x.from_code::text = f.held_lane AND x.to_code::text = f.lane))), false) THEN 8 END AS failed, CASE WHEN coalesce(bool_or(f.at = 1 AND NOT f.present), false) THEN max(f.key::text) FILTER (WHERE f.at = 1) WHEN coalesce(bool_or(NOT f.present OR f.held_rank IS DISTINCT FROM f.expected), false) THEN NULL::text WHEN coalesce(bool_or(f.lane IS NOT NULL AND NOT (f.held_lane = f.lane OR EXISTS (SELECT 1 FROM "order_status_transitions" x WHERE x.from_code::text = f.held_lane AND x.to_code::text = f.lane))), false) THEN (array_agg(f.lane ORDER BY f.at) FILTER (WHERE f.lane IS NOT NULL AND NOT (f.held_lane = f.lane OR EXISTS (SELECT 1 FROM "order_status_transitions" x WHERE x.from_code::text = f.held_lane AND x.to_code::text = f.lane))))[1] END AS value FROM found f
), verdict AS (
  SELECT coalesce(s.failed, c.failed) AS failed, CASE WHEN s.failed IS NULL THEN c.value ELSE s.value END AS value
  FROM shape s, checked c
), written AS (
  UPDATE "orders" AS t SET "rank" = k.rank, "status_code" = coalesce(k.lane, t.status_code::text)
  FROM k, verdict v
  WHERE t.id = k.key AND v.failed IS NULL
    AND (k.rank IS DISTINCT FROM k.expected OR k.lane IS NOT NULL)
  RETURNING t.*
)
SELECT CASE v.failed WHEN 0 THEN 'invalid_value' WHEN 1 THEN 'invalid_value' WHEN 2 THEN 'unknown_row' WHEN 3 THEN 'move_conflict' WHEN 4 THEN 'invalid_value' WHEN 5 THEN 'invalid_value' WHEN 6 THEN 'unknown_row' WHEN 7 THEN 'move_conflict' WHEN 8 THEN 'transition_refused' END AS code, CASE v.failed WHEN 0 THEN '{"field":"writes"}'::jsonb WHEN 1 THEN '{"field":"lane"}'::jsonb WHEN 2 THEN '{}'::jsonb || jsonb_build_object('id', v.value) WHEN 3 THEN '{}'::jsonb WHEN 4 THEN '{"field":"id"}'::jsonb WHEN 5 THEN '{"field":"writes"}'::jsonb WHEN 6 THEN '{}'::jsonb || jsonb_build_object('id', v.value) WHEN 7 THEN '{}'::jsonb WHEN 8 THEN '{}'::jsonb || jsonb_build_object('to', v.value) END AS params, (SELECT array_agg(t.id) FROM written t) AS written
  INTO refused_code, refused_params, written_keys
FROM verdict v;
  IF refused_code IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = refused_code, DETAIL = refused_params::text;
  END IF;
  RETURN QUERY SELECT g.* FROM "orders_grid" g WHERE g.id = ANY(written_keys);
END
$function$;

REVOKE ALL ON FUNCTION "move_orders"(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "move_orders"(jsonb) TO "anonymous";
