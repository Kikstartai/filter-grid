-- The storefront's products: a fixed catalog numbered by generate_series, so every database holds the same rows and the same first page.
CREATE TABLE IF NOT EXISTS catalog_products (
  id integer PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL,
  price bigint NOT NULL,
  stock integer NOT NULL,
  added_on date NOT NULL
);

INSERT INTO catalog_products (id, name, category, price, stock, added_on)
SELECT n,
  (ARRAY['Linen', 'Oak', 'Copper', 'Wool', 'Stone', 'Cedar', 'Clay', 'Brass'])[1 + n % 8]
    || ' ' ||
  (ARRAY['lamp', 'bowl', 'chair', 'throw', 'vase', 'shelf', 'mug', 'rug', 'clock', 'tray'])[1 + (n / 8) % 10]
    || ' ' || n,
  (ARRAY['lighting', 'kitchen', 'furniture', 'textiles', 'decor'])[1 + n % 5],
  1500 + (n * 7919) % 48500,
  (n * 31) % 40,
  date '2026-01-01' + (n * 3) % 330
FROM generate_series(1, 240) AS n
ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS catalog_products_category__id ON catalog_products (category, id);
CREATE INDEX IF NOT EXISTS catalog_products_price__id ON catalog_products (price, id);
CREATE INDEX IF NOT EXISTS catalog_products_name__id ON catalog_products (name, id);

GRANT SELECT ON catalog_products TO anonymous, grid_reader;
