# The redesign's speed, before and after

Both runs used the production build of the demo on one machine, against the same Neon database (about 180 ms per round trip). "Before" is `main` at 3616e0d, before any phase of the redesign; "after" is the finished redesign. The raw reports are [lag-baseline.md](lag-baseline.md), [orders-timing-baseline.md](orders-timing-baseline.md), [`apps/demo/lag/lag-report.md`](../../apps/demo/lag/lag-report.md) and [`apps/demo/lag/orders-timing.md`](../../apps/demo/lag/orders-timing.md).

## The /orders rows request

From request start to the response's end, 15 loads each, by `apps/demo/lag/orders-timing.spec.ts`. Both columns timed the demo's old `/api/orders` route; the orders grid now reads the Data API directly, so the script times that request instead and `orders-timing.md` holds those figures, which don't compare with these.

| Request                           | Before (median) | After (median) |
| --------------------------------- | --------------- | -------------- |
| First page                        | 789.3 ms        | 569.4 ms       |
| A filter change (Status = Paid)   | 736.9 ms        | 503.3 ms       |
| A sort change (Total, descending) | 740.2 ms        | 534.8 ms       |

The orders grid now runs its count, totals and facets live, where before the index rules refused them without SQL. Asked beside the first page, those full-table reads slowed the page to about 920 ms; the count, total and facet stores now wait for the row store's page before they ask (`RowStore.settled`), so the rows the user waits for go first.

## The editing lag grades

| Number                         | Before, 1x | After, 1x | Before, 4x | After, 4x |
| ------------------------------ | ---------- | --------- | ---------- | --------- |
| 1. Typing in an editor         | A          | A         | B          | A         |
| 2. Starting an edit by typing  | A          | A         | B          | B         |
| 3. Moving on with Tab or Enter | B          | A         | B          | B         |

No grade is worse. The baseline missed its mark on Tab at normal speed (p95 17.8 ms); the redesign meets every mark.
