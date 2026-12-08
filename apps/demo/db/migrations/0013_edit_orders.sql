-- Generated from ORDERS_SERVER_DEF by the SQL package (bun run db:write-functions): change the def or the SQL package and regenerate, never this file.
CREATE OR REPLACE FUNCTION "edit_orders"(edits jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "public", pg_temp AS $function$
DECLARE
  refused_code text;
  refused_params jsonb;
  failures jsonb;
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
    CASE WHEN w.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN w.id::uuid END AS key,
    coalesce(CASE w.field WHEN 'order_number' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'number' AND CASE WHEN jsonb_typeof(w.expected) = 'number' THEN (w.expected #>> '{}')::numeric = trunc((w.expected #>> '{}')::numeric) AND abs((w.expected #>> '{}')::numeric) <= 9007199254740991 ELSE false END) THEN 0 END IS NULL) WHEN 'created_at' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]{1,9})?)?(Z|[+-](0[0-9]|1[0-5]):[0-5][0-9])$' AND pg_input_is_valid(left((w.expected #>> '{}'), 10), 'date')) THEN 0 END IS NULL) WHEN 'status_code' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'customer_name' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'total' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'number' AND CASE WHEN jsonb_typeof(w.expected) = 'number' THEN (w.expected #>> '{}')::numeric = trunc((w.expected #>> '{}')::numeric) AND abs((w.expected #>> '{}')::numeric) <= 9007199254740991 ELSE false END) THEN 0 END IS NULL) WHEN 'region' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'channel' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'item_count' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'number' AND CASE WHEN jsonb_typeof(w.expected) = 'number' THEN (w.expected #>> '{}')::numeric = trunc((w.expected #>> '{}')::numeric) AND abs((w.expected #>> '{}')::numeric) <= 9007199254740991 ELSE false END) THEN 0 END IS NULL) WHEN 'currency' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'priority' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'assignee' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'paid_at' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]{1,9})?)?(Z|[+-](0[0-9]|1[0-5]):[0-5][0-9])$' AND pg_input_is_valid(left((w.expected #>> '{}'), 10), 'date')) THEN 0 END IS NULL) WHEN 'shipped_at' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]{1,9})?)?(Z|[+-](0[0-9]|1[0-5]):[0-5][0-9])$' AND pg_input_is_valid(left((w.expected #>> '{}'), 10), 'date')) THEN 0 END IS NULL) WHEN 'note' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'updated_at' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]{1,9})?)?(Z|[+-](0[0-9]|1[0-5]):[0-5][0-9])$' AND pg_input_is_valid(left((w.expected #>> '{}'), 10), 'date')) THEN 0 END IS NULL) WHEN 'customer_id' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN 0 END IS NULL) WHEN 'assignee_name' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT jsonb_typeof(w.expected) = 'string' THEN 0 END IS NULL) WHEN 'id' THEN (jsonb_typeof(w.expected) = 'null' OR CASE WHEN NOT (jsonb_typeof(w.expected) = 'string' AND (w.expected #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN 0 END IS NULL) ELSE true END, true) AS shaped
  FROM w
), k AS (
  SELECT c.*,
    c.key IS NOT NULL AND row_number() OVER (PARTITION BY c.key, c.field ORDER BY c.at) > 1 AS repeat
  FROM c
), shape AS (
  SELECT CASE WHEN NOT (coalesce(jsonb_typeof((SELECT g.v FROM given g)) = 'array', false) AND coalesce(bool_and(k.typed), true)) THEN 0 WHEN count(*) > 500 THEN 1 WHEN coalesce(bool_or(k.key IS NULL), false) THEN 2 WHEN coalesce(bool_or(k.repeat), false) THEN 3 WHEN NOT coalesce(bool_and(k.shaped), true) THEN 4 END AS failed, CASE WHEN NOT (coalesce(jsonb_typeof((SELECT g.v FROM given g)) = 'array', false) AND coalesce(bool_and(k.typed), true)) THEN NULL::text WHEN count(*) > 500 THEN NULL::text WHEN coalesce(bool_or(k.key IS NULL), false) THEN NULL::text WHEN coalesce(bool_or(k.repeat), false) THEN (array_agg(k.field ORDER BY k.at) FILTER (WHERE k.repeat))[1] WHEN NOT coalesce(bool_and(k.shaped), true) THEN (array_agg(k.field ORDER BY k.at) FILTER (WHERE NOT k.shaped))[1] END AS value FROM k
), locked AS (
  SELECT t.* FROM "orders" t
  WHERE t.id IN (SELECT k.key FROM k) AND (SELECT s.failed FROM shape s) IS NULL
  ORDER BY t.id
  FOR UPDATE OF t
), valued AS (
  SELECT k.*, CASE k.field WHEN 'status_code' THEN CASE WHEN jsonb_typeof(k.value) = 'null' THEN -1 ELSE CASE WHEN NOT jsonb_typeof(k.value) = 'string' THEN 0 WHEN NOT (k.value #>> '{}') = ANY(ARRAY['completed', 'shipped', 'paid', 'pending', 'cancelled', 'refunded', 'failed']::text[]) THEN 1 END END WHEN 'priority' THEN CASE WHEN jsonb_typeof(k.value) = 'null' THEN -1 ELSE CASE WHEN NOT jsonb_typeof(k.value) = 'string' THEN 0 WHEN NOT (k.value #>> '{}') = ANY(ARRAY['normal', 'high', 'low']::text[]) THEN 1 END END WHEN 'assignee' THEN CASE WHEN jsonb_typeof(k.value) = 'null' OR k.value = '""'::jsonb THEN NULL ELSE CASE WHEN NOT jsonb_typeof(k.value) = 'string' THEN 0 WHEN NOT length((k.value #>> '{}')) <= 2000 THEN 1 END END WHEN 'item_count' THEN CASE WHEN jsonb_typeof(k.value) = 'null' THEN -1 ELSE CASE WHEN NOT (jsonb_typeof(k.value) = 'number' AND CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::numeric = trunc((k.value #>> '{}')::numeric) AND abs((k.value #>> '{}')::numeric) <= 9007199254740991 ELSE false END) THEN 0 END END WHEN 'note' THEN CASE WHEN jsonb_typeof(k.value) = 'null' OR k.value = '""'::jsonb THEN NULL ELSE CASE WHEN NOT jsonb_typeof(k.value) = 'string' THEN 0 WHEN NOT length((k.value #>> '{}')) <= 2000 THEN 1 END END ELSE NULL::integer END AS value_failed FROM k
), checked AS (
  SELECT k.at, k.key, k.field,
    CASE
      WHEN NOT k.field = ANY(ARRAY['status_code', 'priority', 'assignee', 'item_count', 'note']::text[]) THEN 'not_editable'
      WHEN k.value_failed IS NOT NULL THEN CASE k.field WHEN 'status_code' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' WHEN 1 THEN 'not_an_option' END WHEN 'priority' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' WHEN 1 THEN 'not_an_option' END WHEN 'assignee' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' WHEN 1 THEN 'too_long' END WHEN 'item_count' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' END WHEN 'note' THEN CASE k.value_failed WHEN -1 THEN 'required' WHEN 0 THEN 'wrong_type' WHEN 1 THEN 'too_long' END ELSE NULL::text END
      WHEN k.field = 'status_code' AND NOT (coalesce(k.expected #>> '{}', '') = coalesce(k.value #>> '{}', '') OR EXISTS (SELECT 1 FROM "order_status_transitions" x WHERE x.from_code::text = coalesce(k.expected #>> '{}', '') AND x.to_code::text = coalesce(k.value #>> '{}', ''))) THEN 'transition_refused'
      WHEN l.id IS NULL THEN 'unknown_row'
      WHEN CASE k.field WHEN 'status_code' THEN l.status_code IS DISTINCT FROM (k.expected #>> '{}') WHEN 'priority' THEN l.priority IS DISTINCT FROM (k.expected #>> '{}') WHEN 'assignee' THEN coalesce(l.assignee, '') IS DISTINCT FROM coalesce((k.expected #>> '{}'), '') WHEN 'item_count' THEN l.item_count IS DISTINCT FROM (k.expected #>> '{}')::bigint WHEN 'note' THEN coalesce(l.note, '') IS DISTINCT FROM coalesce((k.expected #>> '{}'), '') ELSE false END THEN 'conflict'
    END AS code,
    CASE
      WHEN NOT k.field = ANY(ARRAY['status_code', 'priority', 'assignee', 'item_count', 'note']::text[]) THEN '{}'::jsonb
      WHEN k.value_failed IS NOT NULL THEN CASE k.field WHEN 'status_code' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb WHEN 1 THEN '{}'::jsonb ELSE '{}'::jsonb END WHEN 'priority' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb WHEN 1 THEN '{}'::jsonb ELSE '{}'::jsonb END WHEN 'assignee' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb WHEN 1 THEN '{"max":2000}'::jsonb ELSE '{}'::jsonb END WHEN 'item_count' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb ELSE '{}'::jsonb END WHEN 'note' THEN CASE k.value_failed WHEN 0 THEN '{}'::jsonb WHEN 1 THEN '{"max":2000}'::jsonb ELSE '{}'::jsonb END ELSE '{}'::jsonb END
      WHEN k.field = 'status_code' AND NOT (coalesce(k.expected #>> '{}', '') = coalesce(k.value #>> '{}', '') OR EXISTS (SELECT 1 FROM "order_status_transitions" x WHERE x.from_code::text = coalesce(k.expected #>> '{}', '') AND x.to_code::text = coalesce(k.value #>> '{}', ''))) THEN jsonb_build_object('to', coalesce(k.value #>> '{}', ''))
      ELSE '{}'::jsonb
    END AS params,
    CASE k.field WHEN 'status_code' THEN to_jsonb(l.status_code) WHEN 'priority' THEN to_jsonb(l.priority) WHEN 'assignee' THEN to_jsonb(l.assignee) WHEN 'item_count' THEN to_jsonb(l.item_count::float8) WHEN 'note' THEN to_jsonb(l.note) ELSE NULL::jsonb END AS current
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
  UPDATE "orders" AS t SET "status_code" = CASE WHEN r.vals ? 'status_code' THEN (r.vals->'status_code' #>> '{}') ELSE t.status_code END, "priority" = CASE WHEN r.vals ? 'priority' THEN (r.vals->'priority' #>> '{}') ELSE t.priority END, "assignee" = CASE WHEN r.vals ? 'assignee' THEN (r.vals->'assignee' #>> '{}') ELSE t.assignee END, "item_count" = CASE WHEN r.vals ? 'item_count' THEN (r.vals->'item_count' #>> '{}')::bigint ELSE t.item_count END, "note" = CASE WHEN r.vals ? 'note' THEN (r.vals->'note' #>> '{}') ELSE t.note END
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
  RETURN jsonb_build_object('saved', true, 'rows', coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM "orders_grid" g WHERE g.id = ANY(written_keys)), '[]'::jsonb));
END
$function$;

REVOKE ALL ON FUNCTION "edit_orders"(jsonb) FROM PUBLIC;
