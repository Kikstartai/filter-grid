-- Every write to an order stamps updated_at, so a move from the SQL source and one from a Data API function leave the same row.
CREATE OR REPLACE FUNCTION orders_touch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS orders_touch ON orders;
CREATE TRIGGER orders_touch BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_touch();

-- A lane change locks the order, refuses a missing one as unknown_row and a step the transitions do not hold as transition_refused; staying in the lane is no step.
CREATE OR REPLACE FUNCTION move_order_lane("id" uuid, "to" text)
RETURNS SETOF orders_grid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current text;
BEGIN
  SELECT o.status_code INTO current FROM orders o
  WHERE o.id = move_order_lane."id"
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_row'
      USING DETAIL = json_build_object('id', move_order_lane."id")::text;
  END IF;
  IF current <> move_order_lane."to" AND NOT EXISTS (
    SELECT 1 FROM order_status_transitions x
    WHERE x.from_code = current AND x.to_code = move_order_lane."to"
  ) THEN
    RAISE EXCEPTION 'transition_refused'
      USING DETAIL = json_build_object('to', move_order_lane."to")::text;
  END IF;
  UPDATE orders t SET status_code = move_order_lane."to"
  WHERE t.id = move_order_lane."id";
  RETURN QUERY SELECT * FROM orders_grid g WHERE g.id = move_order_lane."id";
END
$$;

-- One move locks the moved order and the anchor in key order, refuses unknown_row, then move_conflict, then transition_refused, and writes core's midpoint; with no room it spreads the orders ranked in the two units above the lower rank's floor, the moved one beside its anchor, at core's truncated step.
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
  current text;
  anchor_rank numeric;
  neighbour numeric;
  mid numeric;
  low numeric;
  changed uuid[];
BEGIN
  IF anchor_id IS NULL OR anchor_id = moved THEN
    RAISE EXCEPTION 'invalid_value' USING DETAIL = '{"field":"id"}';
  END IF;
  PERFORM 1 FROM orders o WHERE o.id IN (moved, anchor_id) ORDER BY o.id FOR UPDATE;
  SELECT o.status_code INTO current FROM orders o WHERE o.id = moved;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_row' USING DETAIL = json_build_object('id', moved)::text;
  END IF;
  SELECT o.rank INTO anchor_rank FROM orders o WHERE o.id = anchor_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'move_conflict' USING DETAIL = '{}';
  END IF;
  IF move_order_rank."lane" IS NOT NULL AND current <> move_order_rank."lane" AND NOT EXISTS (
    SELECT 1 FROM order_status_transitions x
    WHERE x.from_code = current AND x.to_code = move_order_rank."lane"
  ) THEN
    RAISE EXCEPTION 'transition_refused'
      USING DETAIL = json_build_object('to', move_order_rank."lane")::text;
  END IF;
  IF move_order_rank."lane" IS NOT NULL THEN
    UPDATE orders SET status_code = move_order_rank."lane" WHERE orders.id = moved;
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
    UPDATE orders SET rank = mid WHERE orders.id = moved;
    changed := ARRAY[moved];
  ELSE
    low := floor(least(anchor_rank, neighbour));
    WITH packed AS (
      SELECT o.id AS target, o.rank AS v, o.id AS k, 0 AS flag FROM orders o
      WHERE o.rank >= low AND o.rank < low + 2 AND o.id <> moved
      UNION ALL
      SELECT moved, anchor_rank, anchor_id, CASE WHEN down THEN 1 ELSE -1 END
    ), spread AS (
      SELECT target, order_rank_round(
        low + div(2 * (row_number() OVER (ORDER BY v, k, flag))::numeric * 1e20,
          (count(*) OVER () + 1)::numeric) * 1e-20
      ) AS v
      FROM packed
    ), written AS (
      UPDATE orders o SET rank = spread.v
      FROM spread WHERE o.id = spread.target
      RETURNING o.id
    )
    SELECT array_agg(written.id) INTO changed FROM written;
  END IF;
  RETURN QUERY SELECT * FROM orders_grid g WHERE g.id = ANY(changed);
END
$$;

-- A sortable text column takes the collation every source orders by, so its index serves that order.
ALTER TABLE catalog_products ALTER COLUMN name TYPE text COLLATE pg_c_utf8;

-- The conformance rows hold the cases' edges: code-point names, a UUID, a decimal and a board rank.
ALTER TABLE conformance_rows
  ALTER COLUMN name TYPE text COLLATE pg_c_utf8,
  ALTER COLUMN note TYPE text COLLATE pg_c_utf8,
  ALTER COLUMN status TYPE text COLLATE pg_c_utf8,
  ALTER COLUMN tag TYPE text COLLATE pg_c_utf8,
  ADD COLUMN IF NOT EXISTS ref uuid,
  ADD COLUMN IF NOT EXISTS weight numeric,
  ADD COLUMN IF NOT EXISTS rank numeric;
