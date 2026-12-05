-- grid_reader serves only the storefront, so it keeps no grant on the orders views it held before.
REVOKE SELECT ON orders_grid, order_customers, order_status_transitions, conformance_rows
  FROM grid_reader;
