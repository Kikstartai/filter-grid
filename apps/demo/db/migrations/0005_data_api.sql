-- The orders grid reads one view through the Neon Data API as the anonymous role, which may read the view and the lookups (the board embeds the orders under their statuses) and call the move function of 0011, and nothing else.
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

-- The storefront's SQL source pool runs as grid_reader, so a statement it builds can read the catalog and write nothing.
GRANT grid_reader TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO anonymous, grid_reader;

CREATE OR REPLACE VIEW orders_grid AS
SELECT id, order_number, created_at, updated_at, status_code, customer_id,
  customer_name, region, channel, priority, currency, total, item_count,
  paid_at, shipped_at, note, assignee, rank, assignee_name
FROM orders;

CREATE OR REPLACE VIEW order_customers AS
SELECT id AS value, name || ' #' || seq AS label, name, seq
FROM customers;

GRANT SELECT ON orders_grid, order_customers, order_statuses, order_status_transitions
  TO anonymous;
