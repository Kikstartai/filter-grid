-- The orders export route reads the orders table on the server as grid_reader, which may read and never write.
GRANT SELECT ON orders TO grid_reader;
