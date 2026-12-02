# Simplify: `allowAllOperations`

query-grid stops predicting whether a query will be fast. The narrowed tier, pre-counts, time budgets, planner settings, the aggregate table, migration generation and the bench as a library guarantee go. In their place one def switch, `allowAllOperations` on `BaseGridDef`, default true:

- **On:** every operator, sort, Match any, search and grouping is available, and counts, totals, facets and groups are live and exact. Nothing is enforced.
- **Off:** an operator or sort is available only when a declared index answers it, read straight from `OPERATORS`, and the server refuses the rest before any SQL.

This file owns the phase plan and the outstanding list. Finished work is described in `DESIGN.md` and the other docs.

## Decisions

1. The library is a data grid library. It does not verify the application's database performance and ships no schema tooling. A database role `statement_timeout` is the application's optional backstop.
2. Switch off, an operator is available on a field when a declared index of one of its `OPERATORS[op].index` kinds covers that field: a btree `filter` column for equality, `any_of`, blank and not blank; a btree `sort` index's first column for equality and ranges (`greater_*`, `less_*`, `between`, `in_period`); trigram `{ text }` for contains, starts with and ends with; GIN `{ array }` for `any_of` and `all_of` on arrays. Operators with `index: null` are unavailable. A lookup, not a prediction.
3. The lookup is per field and operator, not per combination: a filter and a sort answered by different indexes are both available.
4. Switch off, a column is sortable when it is a btree sort index's first column; then-by follows an index's declared composite order.
5. Switch off, Match any, the search box, Exact count, totals, facets and grouping are unavailable, each with a reason code. The count is the capped count.
6. Switch on, everything runs live and exact.
7. The browser and the server run the same lookup; the server refuses anything else with a reason code before any SQL.
8. Removed: the narrowed tier and `narrowLimit`, pre-counts and `GET /narrowed`, budget tiers and timeouts, `searchLimit` and `searchBudgetMs`, planner settings and `SqlExecutor`'s `settings` argument, the execution plan in `planQuery`, most of `explainUnavailable`, `listMissingIndexes`, `generateGridMigration` and the schema DDL, the bench and the `EXPLAIN` tests as library guarantees. The demo keeps its schema and indexes as plain SQL migrations.
9. The aggregate table is archived at tag `aggregate-v1` and in `future/AGGREGATES.md`, then stripped.
10. Limits are per grid: `pageLimit`, `countCap`, `exportLimit` and `editLimit` live on `PostgresGridDef` with defaults. `createGridHandler` takes no `limits`; the browser reads them from responses and `GET /limits`.
11. The Postgres package is SQL from a query, `createGridHandler`, def validation, and `createPgExecutor(pool)` in a `./pg` entry point with `pg` as a peer dependency.
12. Stored defs are cut. Lane moves and manual order are callbacks on the handler's `moves`; the library writes no move SQL. Facets stay, switch-on only. The browser-only intents stay. Export stays.
13. User-facing terms are allowed, available and unavailable; validators are `validate*`.
14. The old planner bug about a field with its own uncombinable index is moot.

## Phases

1. Archive: tag `aggregate-v1`, write `future/AGGREGATES.md` and this file.
2. Core: `allowAllOperations`, the index lookup, the capabilities and availability rewrite, limits off `GridLimits`, stored defs and the aggregate removed.
3. Postgres: the slim runner and handler, limits from the def, refusal before SQL, move callbacks, `./pg` with `createPgExecutor`, schema tooling removed.
4. React: messages and controls for the new reason codes.
5. Demo: orders with the switch off, the handler on `createPgExecutor`, move callbacks, bench and generator removed, journeys as browser tests.
6. Docs: `DESIGN.md` rewritten, the README, `FEATURES.md`, `EDITING.md`, `ROW-PANEL.md`, the package READMEs and `AGENTS.md` matched.
7. Checks, `/verify` and the build.

## Outstanding

- Phases 2 to 7.

## Future

- Smarter Match any and search with the switch off: an OR whose every term an index answers, and a search over trigram-indexed fields.
- Bringing back the aggregate table (`future/AGGREGATES.md`).
