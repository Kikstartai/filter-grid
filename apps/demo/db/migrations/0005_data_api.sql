-- The orders grid reads one view through the Neon Data API as the anonymous role, which may read the view and the lookups and call the two move functions, and nothing else.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anonymous') THEN
    CREATE ROLE anonymous NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grid_reader') THEN
    CREATE ROLE grid_reader NOLOGIN;
  END IF;
END
$$;

-- The SQL source's pool runs as grid_reader, so a statement it builds can read the grid views and write nothing.
GRANT grid_reader TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO anonymous, grid_reader;

CREATE OR REPLACE VIEW orders_grid AS
SELECT id, order_number, created_at, updated_at, status_code, customer_id,
  customer_name, region, channel, priority, currency, total, item_count,
  paid_at, shipped_at, note, assignee, rank
FROM orders;

CREATE OR REPLACE VIEW order_customers AS
SELECT id AS value, name || ' #' || seq AS label, name, seq
FROM customers;

GRANT SELECT ON orders_grid, order_customers, order_status_transitions
  TO anonymous, grid_reader;

-- Rounded to the digits a double prints back exactly, so the number the page reads is the rank stored and a keyset cursor lands on its row.
CREATE OR REPLACE FUNCTION order_rank_round(value numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN value = 0 THEN 0
    ELSE round(value, 14 - floor(log(abs(value)))::int) END
$$;

-- A lane change is refused unless the order's status allows the step; a refusal is raised as its code with its params as JSON in the detail.
CREATE OR REPLACE FUNCTION move_order_lane("id" uuid, "to" text)
RETURNS SETOF orders_grid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE orders t SET status_code = move_order_lane."to", updated_at = now()
  WHERE t.id = move_order_lane."id"
    AND EXISTS (
      SELECT 1 FROM order_status_transitions x
      WHERE x.from_code = t.status_code AND x.to_code = move_order_lane."to"
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'transition_refused'
      USING DETAIL = json_build_object('to', move_order_lane."to")::text;
  END IF;
  RETURN QUERY SELECT * FROM orders_grid g WHERE g.id = move_order_lane."id";
END
$$;

-- One move locks the anchor, reads its neighbour from the rank index and writes the halfway rank; when no value fits, the rows packed around the gap are spread out with the moved row among them.
CREATE OR REPLACE FUNCTION move_order_rank(
  "id" uuid, "after" uuid DEFAULT NULL, "before" uuid DEFAULT NULL,
  "lane" text DEFAULT NULL
)
RETURNS SETOF orders_grid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  moved uuid := move_order_rank."id";
  anchor_id uuid := coalesce(move_order_rank."after", move_order_rank."before");
  down boolean := move_order_rank."after" IS NOT NULL;
  anchor_rank numeric;
  neighbour numeric;
  mid numeric;
  low numeric;
  changed uuid[];
BEGIN
  IF anchor_id IS NULL OR anchor_id = moved THEN
    RAISE EXCEPTION 'invalid_value' USING DETAIL = '{"field":"id"}';
  END IF;
  IF move_order_rank."lane" IS NOT NULL THEN
    PERFORM move_order_lane(moved, move_order_rank."lane");
  END IF;
  SELECT o.rank INTO anchor_rank FROM orders o
  WHERE o.id = anchor_id AND EXISTS (SELECT 1 FROM orders m WHERE m.id = moved)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'move_conflict' USING DETAIL = '{}';
  END IF;
  IF down THEN
    SELECT o.rank INTO neighbour FROM orders o
    WHERE (o.rank, o.id) > (anchor_rank, anchor_id) AND o.id <> moved
    ORDER BY o.rank ASC, o.id ASC LIMIT 1;
  ELSE
    SELECT o.rank INTO neighbour FROM orders o
    WHERE (o.rank, o.id) < (anchor_rank, anchor_id) AND o.id <> moved
    ORDER BY o.rank DESC, o.id DESC LIMIT 1;
  END IF;
  IF neighbour IS NULL THEN
    mid := CASE WHEN down THEN floor(anchor_rank) + 1 ELSE ceil(anchor_rank) - 1 END;
  ELSE
    mid := order_rank_round((anchor_rank + neighbour) * 0.5);
  END IF;
  IF neighbour IS NULL
    OR (mid > least(anchor_rank, neighbour) AND mid < greatest(anchor_rank, neighbour)) THEN
    UPDATE orders SET rank = mid, updated_at = now() WHERE orders.id = moved;
    changed := ARRAY[moved];
  ELSE
    low := floor(least(anchor_rank, neighbour));
    WITH packed AS (
      SELECT o.id AS target, o.rank AS v, o.id AS k, 0 AS flag FROM orders o
      WHERE o.rank > low AND o.rank < low + 2 AND o.id <> moved
      UNION ALL
      SELECT moved, anchor_rank, anchor_id, CASE WHEN down THEN 1 ELSE -1 END
    ), spread AS (
      SELECT target, order_rank_round(
        low + row_number() OVER (ORDER BY v, k, flag) * 2::numeric / (count(*) OVER () + 1)
      ) AS v
      FROM packed
    ), written AS (
      UPDATE orders o SET rank = spread.v, updated_at = now()
      FROM spread WHERE o.id = spread.target
      RETURNING o.id
    )
    SELECT array_agg(written.id) INTO changed FROM written;
  END IF;
  RETURN QUERY SELECT * FROM orders_grid g WHERE g.id = ANY(changed);
END
$$;

REVOKE ALL ON FUNCTION move_order_lane(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION move_order_rank(uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION move_order_lane(uuid, text) TO anonymous;
GRANT EXECUTE ON FUNCTION move_order_rank(uuid, uuid, uuid, text) TO anonymous;
