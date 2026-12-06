# @kikstart/filter-grid-sql

A filter-grid source over Postgres. `createSqlSource(def, execute)` turns a grid def and the application's own executor into `GridFunctions`: parameterised SQL over one view (or table) per grid. The package imports no `pg`; the application runs each statement.

```ts
import { createSqlSource, type SqlGridDef } from "@kikstart/filter-grid-sql";

const ORDERS_SQL_DEF: SqlGridDef = {
  ...ORDERS_GRID_DEF,
  relation: "orders_view",
  indexes: [
    { filter: [], sort: ["created_at"] },
    { filter: ["status_code"], sort: ["created_at"] },
    { text: "customer_name" },
  ],
  statementTimeoutMs: 5000,
};

const functions = createSqlSource(ORDERS_SQL_DEF, (sql, signal) =>
  runOnMyPool(sql.text, sql.values, signal),
);
```

- **Filters, the search and the keyset** are core's `Condition` (`buildQueryCondition`, `buildKeysetCondition`), printed as SQL; the package decides syntax only.
- **Rows** page by keyset: the sort columns and the key, in the first sort's direction (core's `listOrderKeys`). The cursor is this source's own: hand it back only to the same source.
- **The search** is one group per word, ANDed, each an `OR` of `ILIKE` on the text fields and `=` on the number fields the word parses as; give each searched text field a trigram index (`{ text: "field" }`) so Postgres reads it.
- **count** is capped at `countCap` unless asked for exactly; **totals**, **facets**, **groups** and **export** (paged, refused past `exportLimit`) light up from the def.
- **The index allowlist**: a filtered field must be named by some index in `indexes`, a sorted field must be in some index's `sort`. Anything else is refused with `filter_not_indexed` or `sort_not_indexed` before any SQL.
- **Timeouts**: run the pool under `statement_timeout`. A Postgres cancel (`57014`) on a request that is still live is refused as `query_timeout` with the grid's `statementTimeoutMs`.
- **Edits** run only with the `edit` option (`{ fields, transitions?, authorize? }`): one statement locks the rows, checks every expected value and writes all cells or none.
- Moves (`changeLane`, `reorderRow`, `transitions`) and `options` are the application's; spread them onto the returned functions.

Every refusal is a `SourceError` with a code and params; the grid shows the matching `errors.<code>` message from `@kikstart/filter-grid/messages`.

The translator is `src/sql.ts`. The package runs the conformance cases from `@kikstart/filter-grid/conformance` against a real database in the demo's `test:db`.
