-- The conformance suite's rows, which db/conformance-api.test.ts writes before each run, so the PostgREST source answers the same cases as the memory and SQL sources.
CREATE TABLE IF NOT EXISTS conformance_rows (
  id bigint PRIMARY KEY,
  name text NOT NULL,
  note text,
  status text NOT NULL,
  tag text,
  qty bigint,
  amount bigint NOT NULL,
  day date,
  at timestamptz NOT NULL,
  labels text[]
);

GRANT SELECT ON conformance_rows TO anonymous, grid_reader;
