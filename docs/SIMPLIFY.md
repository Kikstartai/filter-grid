# Simplify: `enforceIndexes`

query-grid stops predicting whether a query will be fast. The narrowed tier, pre-counts, time budgets, planner settings, the aggregate table, migration generation and the bench as a library guarantee go. In their place: a server grid always declares its indexes, which say what it can filter and sort, and one def switch, `enforceIndexes`, default true, says how far they reach.

- **Enforced:** an operator or sort is available only when a declared index answers it, read straight from `OPERATORS`, and the server refuses the rest before any SQL.
- **Not enforced:** a covered field offers every operator of its kind, and Match any, the search, grouping, Exact count, totals and facets run live. Nothing is refused for the indexes.

This file owns the phase plan and the outstanding list. Finished work is described in `DESIGN.md` and the other docs.

## Decisions

1. The library is a data grid library. It does not verify the application's database performance and ships no schema tooling. A database role `statement_timeout` is the application's optional backstop.
2. The switch is `enforceIndexes` on `BaseGridDef`, default true: a grid is enforced unless the application opts out.
3. A server grid always declares its indexes; they are the one declaration of what is filterable and sortable. Whichever way the switch is set, the UI offers filters and sorts only on fields an index covers (any field an index names, in any position).
4. Enforced, an operator is available on a field when a declared index of one of its `OPERATORS[op].index` kinds covers it: a btree `filter` column for equality, `any_of`, blank and not blank; a btree `sort` index's first column for equality and ranges (`greater_*`, `less_*`, `between`, `in_period`); trigram `{ text }` for contains, starts with and ends with; GIN `{ array }` for `any_of` and `all_of` on arrays. Operators with `index: null` are unavailable. A sort is available on a sort index's first column; then-by follows a declared composite order.
5. The lookup is per field and operator, not per combination: a filter and a sort answered by different indexes are both available.
6. Enforced, Match any, the search box, Exact count, totals, facets and grouping are unavailable, each with a reason code, and the count is the capped count. The server refuses anything the declared indexes do not answer, with a reason code, before any SQL.
7. Not enforced, a covered field offers every operator of its kind, negations included, and Match any, the search, grouping, Exact count, totals and facets are available, computed live. Nothing is checked against the indexes or refused for them.
8. Client grids (`createMemorySource`) declare no indexes: every field offers every operator and every sort, and Match any, the search, grouping, totals and facets are available, as if enforcement were off on every field.
9. One derivation in core feeds the browser and the server for all three: the switch and a client grid change the input to the `OPERATORS` lookup (the coverage), never whether it runs.
10. Removed: the narrowed tier and `narrowLimit`, pre-counts and `GET /narrowed`, budget tiers and timeouts, `searchLimit` and `searchBudgetMs`, planner settings and `SqlExecutor`'s `settings` argument, the execution plan in `planQuery`, most of `explainUnavailable`, `listMissingIndexes`, `generateGridMigration` and the schema DDL, the bench and the `EXPLAIN` tests as library guarantees. The demo keeps its schema and indexes as plain SQL migrations.
11. `AvailabilityStore` and `AvailabilityContext` are removed: availability is a pure function of the def, the source's capabilities and the query. `DataSource` loses `fetchNarrowed`; its capabilities lose `narrowLimited`, `isNarrowed`, `narrowBasis`, `isFacetCountExact` and `searchIsOrdered`.
12. The aggregate table is archived at tag `aggregate-v1` and in `future/AGGREGATES.md`, then stripped.
13. Limits are per grid: `pageLimit`, `countCap`, `exportLimit` and `editLimit` live on `PostgresGridDef` with defaults. `createGridHandler` takes no `limits`; the browser reads them from responses and `GET /limits`.
14. The Postgres package is SQL from a query, `createGridHandler`, def validation, and `createPgExecutor(pool)` in a `./pg` entry point with `pg` as a peer dependency.
15. Stored defs are cut. Lane moves and manual order are callbacks on the handler's `moves`; the library writes no move SQL. Facets stay, not-enforced only. The browser-only intents stay. Export stays.
16. The docs name core's second layer Check (Define, Check, Execute, React, Postgres) and principle 2 Index-driven. Allowed, available and unavailable stay the terms for a single control; validators stay `validate*`, and nothing is named `check*`.
17. The old planner bug about a field with its own uncombinable index is moot.

## Phases

1. Archive: tag `aggregate-v1`, write `future/AGGREGATES.md` and this file.
2. Core: the switch, the index lookup over one coverage input, the capabilities and availability rewrite, limits off the old limits type, stored defs and the aggregate removed.
3. Postgres: the slim runner and handler, limits from the def, refusal before SQL, move callbacks, `./pg` with `createPgExecutor`, schema tooling removed.
4. React: messages and controls for the new reason codes, unavailable controls reachable by keyboard.
5. Demo: orders enforced on `createPgExecutor` with a manual-order rank, move callbacks, bench and generator removed, journeys as browser tests.
6. Docs: `DESIGN.md` rewritten, the README, `FEATURES.md`, `EDITING.md`, `ROW-PANEL.md`, the package READMEs and `AGENTS.md` matched.
7. Checks, `/verify` and the build.

## Outstanding

- The browser suite passing with the journeys and the width checks.
- The README, the package READMEs, `FEATURES.md`, `EDITING.md`, `ROW-PANEL.md` and `AGENTS.md` matched to `enforceIndexes`.
- Merge `main`, then wrapup, every check, `/verify` and the build.

## Future

- Grouping while indexes are enforced.
- Smarter Match any and search while indexes are enforced: an OR whose every term an index answers, and a search over trigram-indexed fields.
- Bringing back the aggregate table (`future/AGGREGATES.md`).
