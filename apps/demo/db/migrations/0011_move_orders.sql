-- Core plans every rank a board move writes, so the two functions that computed ranks give way to move_orders, which only checks and writes core's list and is generated into 0012_move_orders.sql.
DROP FUNCTION IF EXISTS move_order_rank(uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS move_order_lane(uuid, text);
DROP FUNCTION IF EXISTS order_rank_round(numeric);
