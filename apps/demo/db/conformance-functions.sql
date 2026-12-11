-- The conformance table's move and edit functions, created in the test session's temporary schema; they hold the rules 0012 and 0013 hold for the orders.
CREATE OR REPLACE FUNCTION "fg_conformance_move"(writes jsonb)
RETURNS SETOF "fg_conformance"
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "pg_temp", pg_temp AS $function$
DECLARE
  refused_code text;
  refused_params jsonb;
  written_keys bigint[];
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
    CASE WHEN w.id ~ '^-?[0-9]{1,15}$' THEN w.id::bigint END AS key,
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
  SELECT t.id AS key, t.rank AS rank, coalesce(t.status::text, '') AS lane
  FROM "fg_conformance" t
  WHERE t.id IN (SELECT k.key FROM k) AND (SELECT s.failed FROM shape s) IS NULL
  ORDER BY t.id
  FOR UPDATE OF t
), found AS (
  SELECT k.at, k.key, k.expected, k.lane, l.key IS NOT NULL AS present, l.rank AS held_rank, l.lane AS held_lane
  FROM k LEFT JOIN locked l ON l.key = k.key
), checked AS (
  SELECT CASE WHEN coalesce(bool_or(f.at = 1 AND NOT f.present), false) THEN 6 WHEN coalesce(bool_or(NOT f.present OR f.held_rank IS DISTINCT FROM f.expected), false) THEN 7 WHEN coalesce(bool_or(f.lane IS NOT NULL AND NOT (f.held_lane = f.lane OR EXISTS (SELECT 1 FROM "fg_conformance_transitions" x WHERE x.from_status::text = f.held_lane AND x.to_status::text = f.lane))), false) THEN 8 END AS failed, CASE WHEN coalesce(bool_or(f.at = 1 AND NOT f.present), false) THEN max(f.key::text) FILTER (WHERE f.at = 1) WHEN coalesce(bool_or(NOT f.present OR f.held_rank IS DISTINCT FROM f.expected), false) THEN NULL::text WHEN coalesce(bool_or(f.lane IS NOT NULL AND NOT (f.held_lane = f.lane OR EXISTS (SELECT 1 FROM "fg_conformance_transitions" x WHERE x.from_status::text = f.held_lane AND x.to_status::text = f.lane))), false) THEN (array_agg(f.lane ORDER BY f.at) FILTER (WHERE f.lane IS NOT NULL AND NOT (f.held_lane = f.lane OR EXISTS (SELECT 1 FROM "fg_conformance_transitions" x WHERE x.from_status::text = f.held_lane AND x.to_status::text = f.lane))))[1] END AS value FROM found f
), verdict AS (
  SELECT coalesce(s.failed, c.failed) AS failed, CASE WHEN s.failed IS NULL THEN c.value ELSE s.value END AS value
  FROM shape s, checked c
), written AS (
  UPDATE "fg_conformance" AS t SET "rank" = k.rank, "status" = coalesce(k.lane, t.status::text)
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
  RETURN QUERY SELECT g.* FROM "fg_conformance" g WHERE g.id = ANY(written_keys);
END
$function$;

CREATE OR REPLACE FUNCTION "fg_conformance_edit"(edits jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "pg_temp", pg_temp AS $function$
DECLARE
  refused_code text;
  refused_params jsonb;
  failures jsonb;
  written_keys bigint[];
BEGIN
WITH given AS (
  SELECT $1::jsonb AS v
), e AS (
  SELECT x.v, x.at FROM given g
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(g.v) = 'array' THEN g.v ELSE '[]'::jsonb END) WITH ORDINALITY AS x(v, at)
), w AS (
  SELECT e.at,
    CASE WHEN jsonb_typeof(e.v->'id') = 'string' THEN e.v->>'id' END AS id,
    CASE WHEN jsonb_typeof(e.v->'field') = 'string' THEN e.v->>'field' END AS field,
    e.v->'value' AS value,
    e.v->'expected' AS expected,
    coalesce(jsonb_typeof(e.v) = 'object'
      AND jsonb_typeof(e.v->'id') = 'string'
      AND jsonb_typeof(e.v->'field') = 'string'
      AND e.v ? 'value' AND e.v ? 'expected', false) AS typed
  FROM e
), c AS (
  SELECT w.*,
    CASE WHEN w.id ~ '^-?[0-9]{1,15}$' THEN w.id::bigint END AS key,
    coalesce(CASE w.field WHEN 'id' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'number' AND CASE WHEN jsonb_typeof(w.expected) = 'number' THEN (w.expected #>> '{}')::numeric = trunc((w.expected #>> '{}')::numeric) AND abs((w.expected #>> '{}')::numeric) <= 9007199254740991 ELSE false END) THEN 0 END IS NULL) WHEN 'name' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'note' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'status' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'tag' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'qty' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'number' AND CASE WHEN jsonb_typeof(w.expected) = 'number' THEN (w.expected #>> '{}')::numeric = trunc((w.expected #>> '{}')::numeric) AND abs((w.expected #>> '{}')::numeric) <= 9007199254740991 ELSE false END) THEN 0 END IS NULL) WHEN 'amount' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'number' AND CASE WHEN jsonb_typeof(w.expected) = 'number' THEN (w.expected #>> '{}')::numeric = trunc((w.expected #>> '{}')::numeric) AND abs((w.expected #>> '{}')::numeric) <= 9007199254740991 ELSE false END) THEN 0 END IS NULL) WHEN 'day' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND pg_input_is_valid((w.expected #>> '{}'), 'date')) THEN 0 END IS NULL) WHEN 'at' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]{1,9})?)?(Z|[+-](0[0-9]|1[0-5]):[0-5][0-9])$' AND pg_input_is_valid(left((w.expected #>> '{}'), 10), 'date')) THEN 0 END IS NULL) WHEN 'labels' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w.expected) = 'array' THEN w.expected ELSE '[]'::jsonb END) x(i) WHERE jsonb_typeof(x.i) <> 'string')) THEN 0 END IS NULL) WHEN 'ref' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN 0 END IS NULL) WHEN 'weight' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'number' THEN 0 END IS NULL) ELSE true END, true) AS shaped
  FROM w
), k AS (
  SELECT c.*,
    c.key IS NOT NULL AND row_number() OVER (PARTITION BY c.key, c.field ORDER BY c.at) > 1 AS repeat
  FROM c
), shape AS (
  SELECT CASE WHEN NOT (coalesce(jsonb_typeof((SELECT g.v FROM given g)) = 'array', false) AND coalesce(bool_and(k.typed), true)) THEN 0 WHEN count(*) > 500 THEN 1 WHEN coalesce(bool_or(k.key IS NULL), false) THEN 2 WHEN coalesce(bool_or(k.repeat), false) THEN 3 WHEN NOT coalesce(bool_and(k.shaped), true) THEN 4 END AS failed, CASE WHEN NOT (coalesce(jsonb_typeof((SELECT g.v FROM given g)) = 'array', false) AND coalesce(bool_and(k.typed), true)) THEN NULL::text WHEN count(*) > 500 THEN NULL::text WHEN coalesce(bool_or(k.key IS NULL), false) THEN NULL::text WHEN coalesce(bool_or(k.repeat), false) THEN (array_agg(k.field ORDER BY k.at) FILTER (WHERE k.repeat))[1] WHEN NOT coalesce(bool_and(k.shaped), true) THEN (array_agg(k.field ORDER BY k.at) FILTER (WHERE NOT k.shaped))[1] END AS value FROM k
), locked AS (
  SELECT t.* FROM "fg_conformance" t
  WHERE t.id IN (SELECT k.key FROM k) AND (SELECT s.failed FROM shape s) IS NULL
  ORDER BY t.id
  FOR UPDATE OF t
), valued AS (
  SELECT k.*, CASE k.field WHEN 'name' THEN CASE WHEN jsonb_typeof(k.value) = 'null' OR k.value = '""'::jsonb THEN -1 ELSE CASE WHEN NOT jsonb_typeof(k.value) = 'string' THEN 0 WHEN NOT length((k.value #>> '{}')) <= 2000 THEN 1 END END WHEN 'note' THEN CASE WHEN jsonb_typeof(k.value) = 'null' OR k.value = '""'::jsonb THEN NULL ELSE CASE WHEN NOT jsonb_typeof(k.value) = 'string' THEN 0 WHEN NOT length((k.value #>> '{}')) <= 2000 THEN 1 END END WHEN 'status' THEN CASE WHEN jsonb_typeof(k.value) = 'null' THEN -1 ELSE CASE WHEN NOT jsonb_typeof(k.value) = 'string' THEN 0 WHEN NOT (k.value #>> '{}') = ANY(ARRAY['open', 'paid', 'shipped']::text[]) THEN 1 END END WHEN 'qty' THEN CASE WHEN jsonb_typeof(k.value) = 'null' THEN NULL ELSE CASE WHEN NOT (jsonb_typeof(k.value) = 'number' AND CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::numeric = trunc((k.value #>> '{}')::numeric) AND abs((k.value #>> '{}')::numeric) <= 9007199254740991 ELSE false END) THEN 0 END END WHEN 'day' THEN CASE WHEN jsonb_typeof(k.value) = 'null' THEN NULL ELSE CASE WHEN NOT (jsonb_typeof(k.value) = 'string' AND (k.value #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND pg_input_is_valid((k.value #>> '{}'), 'date')) THEN 0 END END ELSE NULL::integer END AS value_failed FROM k
), checked AS (
  SELECT k.at, k.key, k.field,
    CASE
      WHEN NOT k.field = ANY(ARRAY['name', 'note', 'status', 'qty', 'day']::text[]) THEN 'not_editable'
      WHEN k.value_failed IS NOT NULL THEN CASE k.field WHEN 'name' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' WHEN 1 THEN 'too_long' END WHEN 'note' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' WHEN 1 THEN 'too_long' END WHEN 'status' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' WHEN 1 THEN 'not_an_option' END WHEN 'qty' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' END WHEN 'day' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' END ELSE NULL::text END
      WHEN k.field = 'status' AND NOT (coalesce(k.expected #>> '{}', '') = coalesce(k.value #>> '{}', '') OR EXISTS (SELECT 1 FROM "fg_conformance_transitions" x WHERE x.from_status::text = coalesce(k.expected #>> '{}', '') AND x.to_status::text = coalesce(k.value #>> '{}', ''))) THEN 'transition_refused'
      WHEN l.id IS NULL THEN 'unknown_row'
      WHEN CASE k.field WHEN 'name' THEN l.name IS DISTINCT FROM (k.expected #>> '{}') WHEN 'note' THEN coalesce(l.note, '') IS DISTINCT FROM coalesce((k.expected #>> '{}'), '') WHEN 'status' THEN l.status IS DISTINCT FROM (k.expected #>> '{}') WHEN 'qty' THEN l.qty IS DISTINCT FROM (k.expected #>> '{}')::bigint WHEN 'day' THEN l.day IS DISTINCT FROM (k.expected #>> '{}')::date ELSE false END THEN 'conflict'
    END AS code,
    CASE
      WHEN NOT k.field = ANY(ARRAY['name', 'note', 'status', 'qty', 'day']::text[]) THEN '{}'::jsonb
      WHEN k.value_failed IS NOT NULL THEN CASE k.field WHEN 'name' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb WHEN 1 THEN '{"max":2000}'::jsonb ELSE '{}'::jsonb END WHEN 'note' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb WHEN 1 THEN '{"max":2000}'::jsonb ELSE '{}'::jsonb END WHEN 'status' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb WHEN 1 THEN '{}'::jsonb ELSE '{}'::jsonb END WHEN 'qty' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb ELSE '{}'::jsonb END WHEN 'day' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb ELSE '{}'::jsonb END ELSE '{}'::jsonb END
      WHEN k.field = 'status' AND NOT (coalesce(k.expected #>> '{}', '') = coalesce(k.value #>> '{}', '') OR EXISTS (SELECT 1 FROM "fg_conformance_transitions" x WHERE x.from_status::text = coalesce(k.expected #>> '{}', '') AND x.to_status::text = coalesce(k.value #>> '{}', ''))) THEN jsonb_build_object('to', coalesce(k.value #>> '{}', ''))
      ELSE '{}'::jsonb
    END AS params,
    CASE k.field WHEN 'name' THEN to_jsonb(l.name) WHEN 'note' THEN to_jsonb(l.note) WHEN 'status' THEN to_jsonb(l.status) WHEN 'qty' THEN to_jsonb(l.qty::float8) WHEN 'day' THEN to_jsonb(to_char(l.day, 'YYYY-MM-DD')) ELSE NULL::jsonb END AS current
  FROM valued k LEFT JOIN locked l ON l.id = k.key
  WHERE (SELECT s.failed FROM shape s) IS NULL
), failed AS (
  SELECT jsonb_agg(CASE WHEN f.code = 'conflict'
      THEN jsonb_build_object('id', f.key::text, 'field', f.field, 'code', f.code, 'params', jsonb_build_object('field', f.field) || f.params, 'current', f.current)
      ELSE jsonb_build_object('id', f.key::text, 'field', f.field, 'code', f.code, 'params', jsonb_build_object('field', f.field) || f.params)
    END ORDER BY f.at) AS failures
  FROM checked f WHERE f.code IS NOT NULL
), r AS (
  SELECT k.key, jsonb_object_agg(k.field, k.value) AS vals FROM k WHERE k.key IS NOT NULL AND k.field IS NOT NULL GROUP BY k.key
), written AS (
  UPDATE "fg_conformance" AS t SET "name" = CASE WHEN r.vals ? 'name' THEN (r.vals->'name' #>> '{}') ELSE t.name END, "note" = CASE WHEN r.vals ? 'note' THEN (r.vals->'note' #>> '{}') ELSE t.note END, "status" = CASE WHEN r.vals ? 'status' THEN (r.vals->'status' #>> '{}') ELSE t.status END, "qty" = CASE WHEN r.vals ? 'qty' THEN (r.vals->'qty' #>> '{}')::bigint ELSE t.qty END, "day" = CASE WHEN r.vals ? 'day' THEN (r.vals->'day' #>> '{}')::date ELSE t.day END
  FROM r
  WHERE t.id = r.key
    AND (SELECT s.failed FROM shape s) IS NULL
    AND (SELECT f.failures FROM failed f) IS NULL
  RETURNING t.*
)
SELECT CASE s.failed WHEN 0 THEN 'invalid_value' WHEN 1 THEN 'too_many_edits' WHEN 2 THEN 'invalid_value' WHEN 3 THEN 'invalid_value' WHEN 4 THEN 'invalid_value' END AS code, CASE s.failed WHEN 0 THEN '{"field":"edits"}'::jsonb WHEN 1 THEN '{"max":500}'::jsonb WHEN 2 THEN '{"field":"id"}'::jsonb WHEN 3 THEN jsonb_build_object('field', s.value) WHEN 4 THEN jsonb_build_object('field', s.value) END AS params, (SELECT f.failures FROM failed f) AS failures, (SELECT array_agg(t.id) FROM written t) AS written
  INTO refused_code, refused_params, failures, written_keys
FROM shape s;
  IF refused_code IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = refused_code, DETAIL = refused_params::text;
  END IF;
  IF failures IS NOT NULL THEN
    RETURN jsonb_build_object('saved', false, 'failures', failures);
  END IF;
  RETURN jsonb_build_object('saved', true, 'rows', coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM "fg_conformance" g WHERE g.id = ANY(written_keys)), '[]'::jsonb));
END
$function$;
