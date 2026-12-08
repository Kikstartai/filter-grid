CREATE TABLE IF NOT EXISTS assignees (
  id text PRIMARY KEY,
  name text COLLATE pg_c_utf8 NOT NULL
);

INSERT INTO assignees (id, name) VALUES
  ('glen', 'Glen Kitchen'),
  ('lerato', 'Lerato Mokoena'),
  ('pieter', 'Pieter Botha'),
  ('priya', 'Priya Naidoo'),
  ('kwame', 'Kwame Mensah'),
  ('wanjiru', 'Wanjiru Otieno')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_assignee_fkey') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_assignee_fkey
      FOREIGN KEY (assignee) REFERENCES assignees (id) NOT VALID;
  END IF;
END $$;

-- The name is copied onto the order, like customer_name, so the grid reads it without a join and an edit of the assignee carries its name.
CREATE OR REPLACE FUNCTION orders_name_assignee() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.assignee_name := (SELECT a.name FROM assignees a WHERE a.id = NEW.assignee);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS orders_name_assignee ON orders;
CREATE TRIGGER orders_name_assignee BEFORE INSERT OR UPDATE OF assignee ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_name_assignee();

-- Copying the names onto the orders is not an edit of them, so it leaves updated_at alone.
ALTER TABLE orders DISABLE TRIGGER orders_touch;
UPDATE orders o SET assignee_name = a.name
FROM assignees a
WHERE a.id = o.assignee AND o.assignee_name IS DISTINCT FROM a.name;
ALTER TABLE orders ENABLE TRIGGER orders_touch;

CREATE OR REPLACE FUNCTION assignees_rename_orders() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE orders SET assignee_name = NEW.name WHERE assignee = NEW.id;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS assignees_rename_orders ON assignees;
CREATE TRIGGER assignees_rename_orders AFTER UPDATE OF name ON assignees
  FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name)
  EXECUTE FUNCTION assignees_rename_orders();

CREATE OR REPLACE VIEW order_assignees AS
SELECT id AS value, name AS label
FROM assignees;

GRANT SELECT ON order_assignees TO anonymous;
