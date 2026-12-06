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

## Open points to test before building

- PostgREST's capped exact count: whether `count=estimated` is exact below the Data API's row cap, which would make it the cap; otherwise a database function the application supplies.
- The SQL source's changeLane and reorderRow: the SQL each writes, matching the demo's `move_order_lane` and `move_order_rank`.

Each is settled by a test and recorded here before the build starts.
