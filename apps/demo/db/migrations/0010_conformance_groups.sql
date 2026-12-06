-- The group conformance case's rows, which db/conformance-api.test.ts writes before each run: more groups than GROUP_LIMIT, with a tie on count at the cut.
CREATE TABLE IF NOT EXISTS conformance_group_rows (
  id bigint PRIMARY KEY,
  size bigint NOT NULL,
  amount bigint NOT NULL
);

GRANT SELECT ON conformance_group_rows TO anonymous;
