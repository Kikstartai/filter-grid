# @kikstart/filter-grid-sql

A filter-grid source over Postgres. `createSqlSource(def, execute)` turns a grid def and the application's own executor into `GridFunctions`: parameterised SQL over one view (or table) per grid. The package imports no `pg`; the application runs each statement.

```ts
import { createSqlSource, type SqlGridDef } from "@kikstart/filter-grid-sql";

const ORDERS_SQL_DEF: SqlGridDef = {
  ...ORDERS_GRID_DEF,
  relation: "orders_view",
  statementTimeoutMs: 5000,
};

const functions = createSqlSource(ORDERS_SQL_DEF, (sql, signal) =>
  runOnMyPool(sql.text, sql.values, signal),
);
```

- **Filters, the search and the keyset** are core's `Condition` (`buildQueryCondition`, `buildKeysetCondition`), printed as SQL; the package decides syntax only.
- **Rows** page by keyset: the sort columns and the key, in the first sort's direction (core's `listOrderKeys`). The cursor is this source's own: hand it back only to the same source.
- **The search** is one group per word, ANDed, each an `OR` of `ILIKE` on the text fields and `=` on the number fields the word parses as; give each searched text field a trigram index so Postgres reads it.
- **count** is capped at `countCap` unless asked for exactly; **totals**, **facets**, **groups** and **export** (paged, refused past `exportLimit`) light up from the def.
- **groups** are one statement: counted, ordered by core's `GROUP_KEEP_ORDER` (the largest first, ties by value) and cut at `GROUP_LIMIT` in Postgres; two levels rank the parents by their whole count and keep the largest children under each.
- **What is too expensive** is the database's to say: every filter and sort the def offers becomes SQL, and the pool's `statement_timeout` stops what runs too long. A Postgres cancel (`57014`) on a request that is still live is refused as `query_timeout` with the grid's `statementTimeoutMs`, as the PostgREST source refuses one. There is no index list to keep in step with the migrations, and the same filter runs, or times out, on both sources.
- **Edits** run only with the `edit` option (`{ fields, transitions?, authorize? }`): one statement locks the rows, checks every expected value and writes all cells or none.
- Moves (`changeLane`, `reorderRow`, `transitions`) and `options` are the application's; spread them onto the returned functions.

Every refusal is a `SourceError` with a code and params; the grid shows the matching `errors.<code>` message from `@kikstart/filter-grid/messages`.

The translator is `src/sql.ts`. The package runs the conformance cases from `@kikstart/filter-grid/conformance` against a real database in the demo's `test:db`.
