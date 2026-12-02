# @kikstart/filter-grid-postgres

The Postgres server half of [filter-grid](https://github.com/Kikstartai/query-grid): a filter and data grid for tables of any size. A server grid's declared indexes decide what it can filter and sort, and while they are enforced (`enforceIndexes`, the default) this package refuses any query they do not answer, before any SQL.

```bash
npm install @kikstart/filter-grid @kikstart/filter-grid-postgres pg
```

It depends on `@kikstart/filter-grid` for the query contract and the index types. The `.` entry imports no React and no `pg`: you pass it one function that runs SQL. The `./pg` entry is that function over a `pg` pool, with `pg` as an optional peer dependency.

```ts
import {
  createGridHandler,
  type PostgresGridDef,
} from "@kikstart/filter-grid-postgres";
import { createPgExecutor } from "@kikstart/filter-grid-postgres/pg";
import { Pool } from "pg";

const ORDERS: PostgresGridDef = {
  id: "orders",
  table: "orders",
  fields: ORDER_FIELDS,
  defaultSort: [{ field: "created_at", direction: "desc" }],
  indexes: [
    { filter: [], sort: ["created_at"] },
    { filter: ["status_code"], sort: ["created_at"] },
    { text: "customer_name" },
  ],
  laneField: "status_code",
};

const handle = createGridHandler({
  def: ORDERS,
  execute: createPgExecutor(new Pool()),
  basePath: "/api/orders",
});

export const GET = (request: Request) => handle(request);
export const POST = (request: Request) => handle(request);
```

- **`createGridHandler({ def, execute, basePath?, options?, moves?, edit?, onError? })`** turns a fetch-standard `Request` into a `Response`. It answers the page, `/count`, `/total`, `/facets`, `/groups`, `/limits` and `/export` itself, and `/options`, `/transitions`, `POST /lane` and `POST /order` through the `options` and `moves` hooks; an omitted hook is a 404. A refusal is a 400, a refused transition or a `move_conflict` a 409, an aborted request a 499 that is not passed to `onError`, anything else a 500. Error bodies are `{ error, message, code, params }`: codes, never sentences.
- **The executor.** `SqlExecutor` is `(sql, signal?) => Promise<rows>`, and every read gets `request.signal`. `createPgExecutor(pool)` marks each statement and cancels exactly its own statement when the request is aborted, behind a transaction pooler too. As an optional backstop, give the database role a `statement_timeout`.
- **Indexes enforced or not.** A filter on a field no index names is always refused, with `unindexed_query`. While indexes are enforced (the default), `assertDeclared` also refuses before any SQL whatever the declared indexes do not answer, per core's `OPERATORS` table, with `filter_unindexed`, `sort_unindexed`, `then_by_unindexed`, `combine_unindexed`, `search_unindexed` or `group_unindexed`; Exact count and facets are refused with `count_unindexed` and `facets_unindexed`, and each total answers unavailable with `totals_unindexed`. With `enforceIndexes: false` an indexed field takes every operator of its filter type, and Match any, the search, grouping, Exact count, totals, facets and groups run as live `count(*)`, `sum` and `GROUP BY` statements, checked against nothing but which fields are indexed.
- **Indexes.** An `IndexDef` is a btree `{ filter, sort }`, a trigram `{ text }` or a GIN `{ array }`. They are the one declaration of what the grid filters and sorts, read by core's lookup: the application creates them in its own schema, and this package ships no schema tooling. `validateGridDef` checks a def against Postgres's rules: the key, the search fields, the indexes, the default order (one way, from an index with no filter, while indexes are enforced), the reorder column, the lane field, the totals, the currencies and the limits.
- **One def per grid.** `PostgresGridDef` is core's `IndexedGridDef` plus `table` and the limits. The application's grid def can also carry React `cell`s for the React package; this package ignores them.
- **Limits.** `pageLimit` (200), `countCap` (10,000), `exportLimit` (50,000; 0 turns export off) and `editLimit` (500) live on the def. A value that is no positive integer throws when the handler is made, and `GET /limits` sends them to the browser.
- **Operators.** One clause per operator of core's `OPERATORS`. `equals` is `=`, several values one array parameter under `= ANY`, an open bound `>` or `<`, `not_between` its two outer sides ORed and `not_equals` `<>`, with `IS NULL` on a nullable field; `contains`, `starts_with` and `ends_with` are `ILIKE` with the value escaped, `not_contains` `NOT ILIKE`, `none_of` `<> ALL($n)`, and array `any_of`, `all_of` and `none_of` `&&`, `@>` and `NOT &&`. `blank` is `IS NULL` and `null` in an `any_of` list `(col = ANY($n) OR col IS NULL)`. `assertDeclared` also refuses an operator the field's filter type does not take (`invalid_op`), one only the browser resolves (`literal_required`) and more than 20 filters (`too_many_filters`).
- **Paging.** Keyset on the sort and the key, one row comparison when the columns run one way and spelled out column by column when they mix. No offset anywhere.
- **Export.** `GET /export` streams the whole filtered result as CSV in keyset pages, refused with `export_too_large` over `exportLimit` before the first page is read. `walkExportPages` yields the same bounded pages for a route with its own encoder.
- **Moves.** `moves` holds `transitions(signal)`, `change(id, to)` and `reorder(move)`; the library writes no move SQL. `POST /lane` calls `change`. A def with `reorderField` gets `POST /order`: it validates `{ id, after, before, lane? }`, calls `change` first when the lane changes, then `reorder`, which writes the order and returns the rows it changed; none is a 409 `move_conflict`.
- **Editing.** With `edit: { fields, authorize? }` the handler serves `POST /edit`: it checks every cell against the def and the editable fields, then one statement locks the rows in key order, compares each cell with the value the user saw and writes all of them or none. At most `editLimit` cells per request; `GET /limits` names the editable fields. The lane field edits only with `moves` and `authorize` both set, along `moves.transitions`.
- **The runner** (`listGridPage`, `getGridCount`, `listGridTotals`, `listFacetCounts`, `listGridGroups`, `walkGridPages`, `walkExportPages`) and the SQL builder are exported for an application that wants its own routes.

The full documentation and the design are in the [repository README](https://github.com/Kikstartai/query-grid#readme). The three packages, `@kikstart/filter-grid`, `@kikstart/filter-grid-react` and `@kikstart/filter-grid-postgres`, are released together at the same version.

MIT licensed.
