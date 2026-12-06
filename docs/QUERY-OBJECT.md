# Query objects

Built. Every source gives the same answer and offers the same features, because core decides every rule and each source only carries it out. Core's conformance cases (`@kikstart/filter-grid/conformance`) run through the memory source in unit tests and through the SQL source and the Data API in `test:db`.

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
- **Groups:** ranked by count descending, then value in the field's own sort order, cut to the limit in the source.
- **Options:** one limit, one minimum query length, ordered by label in text order, matched by `foldCase`.
- **Limits:** the page clamp and the export ceiling apply in every source.
- **Export:** an instant is written in UTC as RFC 3339 with `Z`.
- **Features:** every source supplies every grid function, the SQL source included (options, changeLane, reorderRow, transitions).

The database's statement timeout is not a rule here: it cancels a query that runs too long, and any query that completes answers the same everywhere. Allowed transitions are the application's data, not a rule.

## Decided while building

Each is the closest standard option where the design above did not say, with its reason.

- **A list field sorts in no source:** a row holds many of its values, so it has no single place in an order.
- **A null sorts per the rule only where it can occur:** SQL prints `NULLS LAST`/`NULLS FIRST` only on a nullable column; on the others Postgres's default is the same placement, and the shorter text keeps the plans unchanged.
- **The keyset is null-aware:** past a null on an ascending key only the other nulls continue (by the next key); descending, every non-null value follows. A row comparison is used only when every key is non-nullable and runs one way.
- **A memory instant with no offset is UTC**, and a fraction finer than a microsecond rounds half to even, as Postgres's `timestamptz` input does.
- **A filter's wall time takes the grid zone's offset at that time** (`toZoneTime`, read twice so a change of offset that day is seen); a wall time the zone skips takes the offset after the change. An exported instant keeps its microseconds, trailing zeros dropped.
- **An `id` field is a UUID** in a filter, a cursor and a cell read alike; the demo and the test fixtures that keyed `id` fields with other text now use UUIDs.
- **Buckets are ranked first, then dropped:** groups and facets rank every bucket (the blank one after every value on a tie) and cut to the limit, and only then drop a value that cannot head a group, as the database does.
- **A bucket's label is the smallest label in text order** (`min()` under `pg_c_utf8`); memory does the same.
- **PostgREST's blank bucket:** PostgREST groups by the column as it is, so null and empty text are two buckets there. Facets merge them in the source (a facet has no limit, so the merge is exact); groups read the blank rows in a second aggregate request and rank them with the rest, so the cut stays exact.
- **Options read the rows whose label matches,** then take each value's smallest label: SQL filters in `WHERE` (not `HAVING`), memory filters rows the same way, and a row with a blank value or a blank label is no option. A typed text under the minimum length lists options unfiltered. An array field with no declared options is refused with `no_option_lookup` in every source.
- **PostgREST options:** PostgREST cannot order by a `min()` label (`order=label` names a column that does not exist, measured on the Data API), so a field labelled by another column reads its options from a lookup relation with one row per value, ordered by label then value; without one it is refused with `no_option_lookup`. A field labelled by itself reads its distinct values from the grid relation. The lookup's `order` option is removed: options are ordered by label everywhere.
- **PostgREST orders text by the column's collation:** it cannot print `COLLATE`, so the application declares a sortable text column `COLLATE pg_c_utf8` (or uses a database whose default is the builtin `C.UTF-8`, which orders the same way).
- **A `*` in a PostgREST text match is refused** with `unsupported_character` `{ character: "*" }`: PostgREST reads every `*` in a like pattern as a wildcard and has no escape for it.
- **The SQL source's options read the grid relation** when the application names no lookup (`createSqlSource(def, execute, { lookups })`), so it supplies `options` like the others.
- **Under Match any the SQL source reads behind `OFFSET 0`:** a planner hint the source picks from the query, not a rule; every source still gives the same rows.
- **Limits are core constants:** `COUNT_CAP` 10,000, `PAGE_LIMIT_MAX` 1000, `EXPORT_CEILING` 10,000 (the count cap), `GROUP_LIMIT` 200, `OPTION_LIMIT` 20 and `OPTION_MIN_LENGTH` 2; the SQL and PostgREST sources' `countCap`, `pageLimit` and `exportLimit` options are removed.

## Settled by test

- **PostgREST's capped count is exact:** the source sends `Prefer: count=exact` and clamps the answer to `COUNT_CAP`, marking it capped when it goes over; the SQL source keeps its bounded `LIMIT cap + 1` count, and both give the same answer. `Prefer: count=estimated` is rejected: above `db-max-rows` PostgREST answers with the planner's estimate, which can sit under the cap when far more rows match. Measured on the demo: Status = refunded and Shipped is blank matches 15,494 orders, but the planner estimates 3,452 (correlated columns), so an estimated count would show 3,452 and the one-read export would cut silently at 10,000. Exact counts through the Data API measured 620,000 rows in about 240 ms warm (645 ms cold) and a 546,420-row ILIKE in about 320 ms; a slower count is cut by the statement timeout as `query_timeout`, like every other read. `db_max_rows = 10000` stays as the Data API's response row cap, which the one-read export fits under. A database function is ruled out: PostgREST filters a function's result after it returns, so it could not cap the count without a third filter printer.
- **The SQL source's changeLane and reorderRow:** one parameterised statement each, built from CTEs like the edit SQL, written only when the application opts in to edits. changeLane locks the row, checks the transitions table in the same statement and updates. reorderRow locks the moved row and the anchor in key order, reads the anchor's neighbour on the `(rank, key)` index, and writes core's midpoint, rounded to 15 significant digits; with no room it spreads the packed window. Transitions become plain data, `{ relation, from, to }`, the shape the PostgREST source already takes, and light up the `transitions` function. The application keeps `updated_at` with a trigger.
- **Groups load one level per request:** the `groups` function answers only the first key of `query.group`, and `GroupHeader` has no `children`. Expanding a parent whose level is not the last asks `groups` again with the parent's group filters and the remaining keys (`{ ...getGroupQuery(def, query, path), group: query.group.slice(path.length) }`), the server-side row model of AG Grid and its peers. Each node carries its own `truncated`, `status` and `error`; collapsing keeps the children. Reason: two levels on PostgREST made one request per kept parent (up to 200) on every load, and a two-level statement in SQL was a ranking the other sources could not share; now each expand is one bounded request and the rule lives in core's group store.
- **An export is one count and one read:** `EXPORT_CEILING` equals `COUNT_CAP`, 10,000. `buildExportQuery` gives a count capped at the ceiling and a rows read limited to it; every source counts first, refuses a capped count with `export_too_large` `{ limit }` before reading any row (`validateExportCount`), and otherwise reads every row in one request: one statement in SQL (`LIMIT` the ceiling), one PostgREST read with `limit` the ceiling, which the Data API's maximum rows of 10,000 allows. The check is safe in PostgREST because its count is exact (see PostgREST's capped count). Paging an export (`EXPORT_PAGE_SIZE`, `walkExportPages`, `walkGridPages`) and reading one row past the ceiling are removed. Reason: one user action makes a fixed, small number of requests, never a loop of them, and reading 51 pages before refusing broke that; the count cap already proves "too many" in one request, and one cap keeps both limits in agreement. A source may lower the ceiling (`exportCeiling`, clamped to core's) but never raise it; the option exists so each source's refusal is testable with a few rows.
- **Board moves agree everywhere:** a missing moved row is `unknown_row` with its id; a missing anchor is `move_conflict`; a refused lane is `transition_refused`, and a refusal writes nothing. Core's no-room rule is the window spread, not a renumbering of every row. Core rounds ranks in decimal arithmetic, so it writes the same rank as the database. The demo's `move_order_lane` and `move_order_rank` change to match, and lock both rows in key order so two moves cannot deadlock.
- **A move is checked in core before any source runs it** (`normalizeRowMove`, `normalizeMoveId`): no anchor, or the row anchored on itself, is `invalid_value` `{ field: "id" }`; then a moved id that cannot be a key is `unknown_row` and an anchor that cannot be one is `move_conflict`, as if the row were missing; ids take the spelling Postgres prints (`normalizeRowKey`: a lowercase UUID, an integer without leading zeros). Each source then refuses in the same order: `unknown_row`, `move_conflict`, `transition_refused`. Reason: a malformed id otherwise reached the database as a cast error, a code no other source gives.
- **A lane step is allowed when the transitions hold it, and staying in the lane is no step.** With no transitions the memory and SQL sources allow any of the lane field's options (`listAllTransitions`), the board's own default.
- **The SQL source's moves light up with `edit`:** `changeLane` and `transitions` when the def has a `laneField`, `reorderRow` when it has a `reorderField`. A reorder into another lane writes the lane on the moved row only; the neighbour is read over the whole order, as core reads it. A lane is written as text, as an edit writes it.
- **The spread is exact in both places:** the window is `low <= rank < low + 2` with `low` the floor of the lower of the anchor and its neighbour; row `i` of `n` gets `low + 2i / (n + 1)` truncated to 20 decimal places (`div` in SQL) and then rounded to 15 significant digits. Reason: a division Postgres rounds to its own scale could differ from core's in the last digit, and a rank at the window's floor would otherwise be left out and break ties.
- **The PostgREST source's `changeLane: "update"` is removed:** a plain update cannot check the transitions in the same statement, so it would move a lane every other source refuses. Lane changes run through a function `(id, to)`.
- **The PostgREST move cases run on the demo's order functions** (`moves-db.test.ts`), not the conformance table: a move through PostgREST is the application's function, and giving the anonymous role a function that writes the conformance table would widen what it may do.
- **A case a source cannot express is part of the conformance:** a case may name the problem a source refuses with (`unsupported`), and each suite names the codes it refuses (the PostgREST suite: `unsupported_character`), so the `*` search is checked as a literal in memory and SQL and as a refusal in PostgREST.
- **The key is a declared field in every def:** every source, the memory source included, pages after the key, so `listOrderKeys` needs its field and type; a def whose rows carry an undeclared `id` is refused with `unknown_field`. The demo's editing def now declares its hidden `id`, as the tasks and catalog defs do.
- **A tie on count is broken in the field's own sort order:** `GROUP_KEEP_ORDER` is count descending, then the value as a sort on that field orders it: numbers numerically, instants chronologically, text by code point, the blank bucket last. PostgREST orders by the column natively, the SQL source orders by the column (not its `::text`) under the collation a sort uses and groups by the column, and memory and PostgREST's re-rank compare buckets with `compareBuckets(order, field)`, which reads each value as `orderRows` does (`readCellValue`, `compareCellValues`). The group conformance case (`CONFORMANCE_GROUP_CASES`: 201 groups on a number field, the 200th and 201st tied on count, 9 kept where text order would keep 10) runs through all three sources, the PostgREST one on the demo's `conformance_group_rows`. Reason: a difference between sources is a bug, and text order on a number field was a cut PostgREST could not print.
