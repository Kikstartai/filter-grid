-- One btree per declared sort index: the filter columns, the sort columns, then the key.
CREATE INDEX IF NOT EXISTS auto_orders_created_at ON orders USING btree (created_at, id);
CREATE INDEX IF NOT EXISTS auto_orders_total ON orders USING btree (total, id);
CREATE INDEX IF NOT EXISTS auto_orders_status_code__created_at ON orders USING btree (status_code, created_at, id);
CREATE INDEX IF NOT EXISTS auto_orders_status_code__total ON orders USING btree (status_code, total, id);
CREATE INDEX IF NOT EXISTS auto_orders_customer_id__created_at ON orders USING btree (customer_id, created_at, id);
CREATE INDEX IF NOT EXISTS auto_orders_region__created_at ON orders USING btree (region, created_at, id);
CREATE INDEX IF NOT EXISTS auto_orders_channel__created_at ON orders USING btree (channel, created_at, id);
CREATE INDEX IF NOT EXISTS auto_orders_assignee__created_at ON orders USING btree (assignee, created_at, id);
CREATE INDEX IF NOT EXISTS auto_orders_status_code__region__created_at ON orders USING btree (status_code, region, created_at, id);
CREATE INDEX IF NOT EXISTS auto_orders_status_code__channel__created_at ON orders USING btree (status_code, channel, created_at, id);
CREATE INDEX IF NOT EXISTS auto_orders_item_count__total ON orders USING btree (item_count, total, id);

-- The manual order, whole and within a status.
CREATE INDEX IF NOT EXISTS orders_rank ON orders USING btree (rank, id);
CREATE INDEX IF NOT EXISTS orders_status_code__rank ON orders USING btree (status_code, rank, id);

-- A trigram index answers contains, starts with and ends with on the customer name.
CREATE INDEX IF NOT EXISTS auto_orders_customer_name_trgm ON orders USING gin (customer_name gin_trgm_ops);
