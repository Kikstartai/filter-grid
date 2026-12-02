-- The board's manual order: one numeric rank per order, never shown, filtered or exported, numbered by setup in batches before every row is held to a value.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rank numeric;
ALTER TABLE orders ALTER COLUMN rank SET NOT NULL;
