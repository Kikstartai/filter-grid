# Query objects

Settled design, not yet built. Every source gives the same answer and offers the same features, because core decides every rule and each source only carries it out.

## The pattern

A query object (Fowler, _Patterns of Enterprise Application Architecture_): core combines the grid def with the current query into one plain, backend-neutral object per request, and each source interprets it. `condition.ts` is the first part of it.

```
buildRowsQuery(def, query, limit)   → RowsQuery   { where, order, after, limit }
buildCountQuery(def, query)         → CountQuery  { where, cap }
buildTotalsQuery(def, query)        → TotalsQuery { where, sums }
buildFacetsQuery(def, query, field) → FacetsQuery { where, field, order }
buildGroupsQuery(def, query)        → GroupsQuery { where, by, order, limit }
buildOptionsQuery(def, field, text) → OptionsQuery { match, order, limit, minLength }
buildExportQuery(def, query)        → ExportQuery { where, order, columns, ceiling }
```

The memory source evaluates each object, the SQL source prints it as SQL and the PostgREST source as a PostgREST read; every switch over its parts is exhaustive. The grid functions' inputs keep their shape and are renamed so the names are free: `PageQuery` → `RowsInput`, `CountQuery` → `CountInput`, `ExportQuery` → `ExportInput`. An application writing its own functions calls the same builders.

## Rules core decides

- **Text order:** Unicode code point, case-sensitive, the `pg_c_utf8` collation. Memory compares code points; SQL prints `COLLATE pg_c_utf8`; a sortable text column is declared `COLLATE pg_c_utf8` so its index serves the order (PostgreSQL "Collation Support"). ICU is ruled out: the browser's and the server's versions differ.
- **Blanks in a sort:** ascending nulls last, descending nulls first, the placement one btree serves both ways; empty text is ordinary text in a sort. Every source sorts and pages on a nullable column and on the key as a then-by.
- **Case folding:** Unicode simple lowercase mapping, one `foldCase` in core, matching ILIKE under `pg_c_utf8`.
- **Text matches are literal:** a source that cannot express a literal refuses with a code (PostgREST and `*`).
- **Instants:** a wall time with no offset is in the grid's time zone, rewritten by `withLiteralFilters`; comparison at microsecond precision (RFC 3339).
- **UUIDs:** lowercase canonical form (RFC 9562).
- **Paging:** every source continues after the last row's sort tuple; the memory source pages by keyset too.
- **Counts:** exact up to a cap of 10,000, then capped, the same everywhere.
- **Facets:** one blank bucket per field (null or empty text).
- **Totals:** the exact decimal sum, given as the nearest number.
- **Groups:** ranked by count descending, then value by text order, cut to the limit in the source.
- **Options:** one limit, one minimum query length, ordered by label in text order, matched by `foldCase`.
- **Limits:** the page clamp and the export ceiling apply in every source.
- **Export:** an instant is written in UTC as RFC 3339 with `Z`.
- **Features:** every source supplies every grid function, the SQL source included (options, changeLane, reorderRow, transitions).

The database's statement timeout is not a rule here: it cancels a query that runs too long, and any query that completes answers the same everywhere. Allowed transitions are the application's data, not a rule.

## Settled by test

- **PostgREST's capped count:** the source keeps `Prefer: count=estimated` and clamps the answer to the cap. PostgREST counts exactly up to `db-max-rows` and plans above it (PostgREST "Estimated Count"; its count query is wrapped in `LIMIT db-max-rows + 1`), so the answer is "exact up to 10,000, else 10,000+" in every case. The application sets the Data API's maximum rows per request to the cap (Neon `db_max_rows = 10000`); without it the answer is still right but the count is unbounded. Measured on the demo: today `estimated` returns the full exact count. A database function is ruled out: PostgREST filters a function's result after it returns, so it could not cap the count without a third filter printer.
- **The SQL source's changeLane and reorderRow:** one parameterised statement each, built from CTEs like the edit SQL, written only when the application opts in to edits. changeLane locks the row, checks the transitions table in the same statement and updates. reorderRow locks the moved row and the anchor in key order, reads the anchor's neighbour on the `(rank, key)` index, and writes core's midpoint, rounded to 15 significant digits; with no room it spreads the packed window. Transitions become plain data, `{ relation, from, to }`, the shape the PostgREST source already takes, and light up the `transitions` function. The application keeps `updated_at` with a trigger.
- **Board moves agree everywhere:** a missing moved row is `unknown_row` with its id; a missing anchor is `move_conflict`; a refused lane is `transition_refused`, and a refusal writes nothing. Core's no-room rule is the window spread, not a renumbering of every row. Core rounds ranks in decimal arithmetic, so it writes the same rank as the database. The demo's `move_order_lane` and `move_order_rank` change to match, and lock both rows in key order so two moves cannot deadlock.
