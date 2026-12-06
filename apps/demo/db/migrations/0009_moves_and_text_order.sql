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
