-- Core plans every rank a board move writes, so the two functions that computed ranks give way to one that only checks and writes core's list.
DROP FUNCTION IF EXISTS move_order_rank(uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS move_order_lane(uuid, text);
DROP FUNCTION IF EXISTS order_rank_round(numeric);

-- One move takes the write list core planned, [{ id, expected, rank, lane? }] with the moved order first: it locks every order in the list in key order, refuses a missing moved order as unknown_row, any order that is gone or no longer holds the rank the browser read as move_conflict, and a lane step the transitions do not hold as transition_refused, and writes only when all of it holds.
CREATE OR REPLACE FUNCTION move_orders(writes jsonb)
RETURNS SETOF orders_grid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ids uuid[];
  expects numeric[];
  ranks numeric[];
  lanes text[];
  refused text;
  changed uuid[];
BEGIN
  IF jsonb_typeof(writes) IS DISTINCT FROM 'array' OR jsonb_array_length(writes) = 0 THEN
    RAISE EXCEPTION 'invalid_value' USING DETAIL = '{"field":"writes"}';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(writes) e(value)
    WHERE jsonb_typeof(e.value) IS DISTINCT FROM 'object' OR e.value->>'id' IS NULL
  ) THEN
    RAISE EXCEPTION 'invalid_value' USING DETAIL = '{"field":"writes"}';
  END IF;
  SELECT array_agg((e.value->>'id')::uuid ORDER BY e.at),
    array_agg((e.value->>'expected')::numeric ORDER BY e.at),
    array_agg((e.value->>'rank')::numeric ORDER BY e.at),
    array_agg(e.value->>'lane' ORDER BY e.at)
  INTO ids, expects, ranks, lanes
  FROM jsonb_array_elements(writes) WITH ORDINALITY e(value, at);
  IF (SELECT count(DISTINCT x) FROM unnest(ids) x) <> cardinality(ids) THEN
    RAISE EXCEPTION 'invalid_value' USING DETAIL = '{"field":"id"}';
  END IF;
  PERFORM 1 FROM orders o WHERE o.id = ANY(ids) ORDER BY o.id FOR UPDATE OF o;
  IF NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = ids[1]) THEN
    RAISE EXCEPTION 'unknown_row' USING DETAIL = json_build_object('id', ids[1])::text;
  END IF;
  IF (
    SELECT count(*) FROM orders o
    JOIN unnest(ids, expects) AS w(id, expected) ON w.id = o.id
    WHERE o.rank IS NOT DISTINCT FROM w.expected
  ) <> cardinality(ids) THEN
    RAISE EXCEPTION 'move_conflict' USING DETAIL = '{}';
  END IF;
  SELECT w.lane INTO refused FROM orders o
  JOIN unnest(ids, lanes) AS w(id, lane) ON w.id = o.id
  WHERE w.lane IS NOT NULL AND w.lane <> o.status_code AND NOT EXISTS (
    SELECT 1 FROM order_status_transitions x
    WHERE x.from_code = o.status_code AND x.to_code = w.lane
  )
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'transition_refused'
      USING DETAIL = json_build_object('to', refused)::text;
  END IF;
  WITH written AS (
    UPDATE orders o SET rank = w.rank, status_code = coalesce(w.lane, o.status_code)
    FROM unnest(ids, expects, ranks, lanes) AS w(id, expected, rank, lane)
    WHERE o.id = w.id AND (w.rank IS DISTINCT FROM w.expected OR w.lane IS NOT NULL)
    RETURNING o.id
  )
  SELECT array_agg(written.id) INTO changed FROM written;
  RETURN QUERY SELECT * FROM orders_grid g WHERE g.id = ANY(changed);
END
$$;

REVOKE ALL ON FUNCTION move_orders(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION move_orders(jsonb) TO anonymous;
