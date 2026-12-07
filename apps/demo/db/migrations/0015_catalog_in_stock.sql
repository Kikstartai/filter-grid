-- The storefront's In stock switch filters a boolean column, so a product's stock count is answered as one.
ALTER TABLE catalog_products
  ADD COLUMN IF NOT EXISTS in_stock boolean GENERATED ALWAYS AS (stock > 0) STORED;
