-- The trigger-maintained status and channel counts are no longer read, so a database set up before this drops them and stops paying for them on every write.
DROP TRIGGER IF EXISTS order_status_channel_counts_on_insert ON orders;
DROP TRIGGER IF EXISTS order_status_channel_counts_on_delete ON orders;
DROP TRIGGER IF EXISTS order_status_channel_counts_on_update ON orders;
DROP FUNCTION IF EXISTS order_status_channel_counts_on_insert();
DROP FUNCTION IF EXISTS order_status_channel_counts_on_delete();
DROP FUNCTION IF EXISTS order_status_channel_counts_on_update();
DROP FUNCTION IF EXISTS order_status_channel_counts_bump(text, text, bigint, bigint[]);
DROP TABLE IF EXISTS order_status_channel_counts_pending;
DROP TABLE IF EXISTS order_status_channel_counts;
