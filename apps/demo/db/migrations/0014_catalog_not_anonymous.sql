-- The storefront reads the catalog on the server as grid_reader, and nothing reads it through the Data API, so the anonymous role keeps no grant on it.
REVOKE SELECT ON catalog_products FROM anonymous;
