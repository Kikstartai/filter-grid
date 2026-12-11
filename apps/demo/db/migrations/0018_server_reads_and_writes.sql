-- The grids read and write only on the server: grid_reader reads the orders and their lookups, grid_writer may only call the orders' move and edit functions, and the anonymous role keeps nothing.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grid_writer') THEN
    CREATE ROLE grid_writer NOLOGIN;
  END IF;
END
$$;

GRANT grid_writer TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO grid_writer;

REVOKE ALL ON orders_grid, order_customers, order_assignees, order_statuses,
  order_status_transitions, conformance_rows, conformance_group_rows
  FROM anonymous;
REVOKE ALL ON FUNCTION move_orders(jsonb) FROM anonymous;
REVOKE ALL ON FUNCTION edit_orders(jsonb) FROM anonymous;
REVOKE USAGE ON SCHEMA public FROM anonymous;

GRANT SELECT ON order_customers, order_assignees, order_statuses,
  order_status_transitions TO grid_reader;
GRANT EXECUTE ON FUNCTION move_orders(jsonb), edit_orders(jsonb) TO grid_writer;
