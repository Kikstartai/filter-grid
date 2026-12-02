# The aggregate table (archived)

Until the `enforceIndexes` simplification, a server grid could keep a trigger-maintained aggregate table beside its main table, so counts, totals, facets and group headers over its aggregated fields were exact at any table size. It was removed with the narrowed tier, because it existed to make a prediction exact, and the library no longer predicts. The last commit that holds it is tagged `aggregate-v1` (a local tag on `main` at `732580f`).

Bringing it back means re-wiring it to the current model, not a drop-in: the reads were chosen by the planner (`isAggregateQuery`), which is gone, and the count types (`aggregate`, `capped`, `exact`) and group sources it fed have been simplified. The trigger logic, the safe backfill and the tests carry over as they are.

## The design

- **Declared on the def.** `BaseGridDef.aggregateBy` named the aggregated fields; `PostgresGridDef.aggregateTable` named the table. Each aggregated field was non-null with fixed `options`, the product of their option counts at most `AGGREGATE_ROWS_MAX` (10,000), and a `laneField` had to be one of them (`validateGridDef` in `index-defs.ts`).
- **The table.** Keyed by every `aggregateBy` column, holding `row_count` and one `sum_<field>` per total field (`listAggregateObjects`).
- **Kept current by triggers.** One `<table>_bump` function upserts a delta; `AFTER INSERT`, `AFTER DELETE` and `AFTER UPDATE OF <keys and totals> WHEN (changed)` triggers call it with `+1`/`-1` and the row's totals. A write costs one or two row upserts.
- **A safe, resumable backfill in three steps** (`aggregateSteps` in `schema-ddl.ts`):
  1. Install: under a short `SHARE ROW EXCLUSIVE` lock, create the table and a `<table>_pending` log, and point the bump at both.
  2. Backfill: in one `REPEATABLE READ` snapshot with no table lock, count the table into the pending log and mark it `backfilled`.
  3. Switch: under the short lock, refuse unless the log is marked, replace the table with the count plus the changes logged since, point the bump at the table alone and drop the log. Each step does nothing once the log is gone, so a rerun is safe.
- **The reads** (`query-runner.ts`, `buildAggregateSql` in `sql-builder.ts`). An aggregate query (no search, no Match any, only non-null `any_of` on aggregated fields) read its count, totals, facets and one-level groups from the table exactly; two-level groups read both levels in one query (`listNestedGroups`). Any other query was counted or summed live up to a cap, or over the narrowed set.
- **In the browser.** `isFacetCountExact`, `subgroupFields` and the subgroup reasons (`subgroup_unaggregated`, `subgroup_filtered`) came from it; the memory source faceted by `aggregateBy`.

## The files at `aggregate-v1`

- `packages/filter-grid-postgres/src/schema-ddl.ts`: `listAggregateObjects`, `aggregateSteps`, the migration rendering.
- `packages/filter-grid-postgres/src/index-defs.ts`: `validateAggregate`, `AGGREGATE_ROWS_MAX`.
- `packages/filter-grid-postgres/src/sql-builder.ts`: `buildAggregateSql`, `sumColumn`.
- `packages/filter-grid-postgres/src/query-runner.ts`: `readAggregate`, `getAggregateTotal`, `listAggregateGroups`, `listNestedGroups`, `listFacetCounts`.
- `packages/filter-grid/src/model/indexes.ts`: `isAggregateQuery`, `isAggregateFilter`, `isSubgroupAnswered`, `isGroupNarrowed`.
- `apps/demo/db/migrations/0002_filter_grid_orders.sql`: the generated migration for the orders grid.

## The tests at `aggregate-v1`

- `apps/demo/db/backfill-db.test.ts`: the three steps against a real database, including writes between the steps and a rerun.
- `packages/filter-grid-postgres/src/groups.test.ts` and `packages/filter-grid/src/model/subgroups.test.ts`: aggregate and nested group reads.
- `packages/filter-grid-postgres/src/index-defs.test.ts`: the def validation rules.
- `apps/demo/db/orders-db.test.ts`: counts, totals and facets matching live counts.
