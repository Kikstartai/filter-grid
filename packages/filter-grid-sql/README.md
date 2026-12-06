# @kikstart/filter-grid-sql

A filter-grid source over Postgres. `createSqlSource(def, execute)` turns a grid def and the application's own executor into `GridFunctions`: parameterised SQL over one view (or table) per grid. The package imports no `pg`; the application runs each statement.

```ts
import { createSqlSource, type SqlGridDef } from "@kikstart/filter-grid-sql";

const ORDERS_SQL_DEF: SqlGridDef = {
  ...ORDERS_GRID_DEF,
  relation: "orders_view",
};

const functions = createSqlSource(ORDERS_SQL_DEF, (sql, signal) =>
  runOnMyPool(sql.text, sql.values, signal),
);
```

- **Filters, the search and the keyset** are core's `Condition` (`buildQueryCondition`, `buildKeysetCondition`), printed as SQL; the package decides syntax only.
- **Rows** page by keyset: the sort columns and the key, in the first sort's direction (core's `listOrderKeys`). The cursor is this source's own: hand it back only to the same source.
- **The search** is one group per word, ANDed, each an `OR` of `ILIKE` on the text fields and `=` on the number fields the word parses as; give each searched text field a trigram index so Postgres reads it.
- **count** is exact up to core's `COUNT_CAP` (10,000) and capped past it, unless asked for exactly; **laneCounts** is one statement with a bounded subquery per lane, each capped the same way; **totals** are the exact decimal sum; **facets** count only the fields the request names, and hold null and empty text in one blank bucket.
- **laneRows**, the board's first page of every lane, is one statement: a `LATERAL` subquery per lane over `unnest` of the lanes, each ordered as the lane's own rows query and cut one row past the limit, so each lane reads its index (lane column, then the sort) and no further; every lane's cursor is the one its own page would carry.
- **groups** are one statement for one level: counted, ordered by core's `GROUP_KEEP_ORDER` (the largest first, ties by value in the field's own sort order) and cut at `GROUP_LIMIT` in Postgres. Expanding a parent asks again for the next level under its filters.
- **export** is one capped count and one statement: a count past core's `EXPORT_CEILING` (lowered with `exportCeiling`) refuses with `export_too_large` before any row is read, and otherwise every row is read with `LIMIT` the ceiling; an instant is written in UTC with `Z`.
- **options** read the grid relation, or a relation named in `lookups`, and match the typed text case-folded, in label order; a list of `values` reads all their labels in one statement (`= ANY`).
- **Text order** is code point, `COLLATE pg_c_utf8`; declare a sortable text column `COLLATE pg_c_utf8` so its index serves the order.
- **What is too expensive** is the database's to say: every filter and sort the def offers becomes SQL, and the pool's `statement_timeout` stops what runs too long. A Postgres cancel (`57014`) on a request that is still live is refused as `query_timeout` with no params, as the PostgREST source refuses one: the timeout is the database's setting, so neither source keeps a copy of it. There is no index list to keep in step with the migrations, and the same filter runs, or times out, on both sources.
- **Edits** run only with the `edit` option (`{ fields, transitions?, authorize?, editLimit? }`): core reads the save first (`normalizeCellEdits`), then one statement carries out core's `EDIT_CHECKS` in their order, locking the rows in key order, and writes all cells or none. A lane cell runs the same lane step a move does. `authorize(write)` sees every save (`{ type: "edits", edits }`) and every move (`{ type: "move", writes }`) once core has read it, and a problem it returns refuses the whole request before any SQL.
- **Moves** light up with `edit` too: `changeLane` and `transitions` when the def has a `laneField`, `reorderRow` when it has a `reorderField`. Each move is the `MoveWrite[]` core planned, read first by `normalizeMoveWrites` and sent as the one JSON parameter of one statement that carries out core's `MOVE_CHECKS` in their order: it refuses a list that is not one planned move (`invalid_value`), then locks its rows in key order and checks each still holds its expected rank and every step against `transitions` (`{ relation, from, to }`, or from one lane option to another without it), and writes only the rows that change, only when all of it holds; it computes no rank. It refuses `unknown_row`, then `move_conflict`, then `transition_refused`, and a refusal writes nothing. Keep `updated_at` with a trigger.
- **Write functions for PostgREST**: `printMoveFunctionSql(def, { name, returns, schema, transitions, roles })` prints the move statement as a security-definer `name(writes jsonb) RETURNS SETOF returns` function, and `printEditFunctionSql(def, { name, returns, schema, transitions, roles, fields, editLimit? })` the edit statement as `name(edits jsonb) RETURNS jsonb`, answering `{ saved: false, failures }` or `{ saved: true, rows }` from `returns`. Both raise a refusal as its code with its params as JSON in the detail, the form `@kikstart/filter-grid-postgrest` reads, and grant `EXECUTE` only to `roles`. Write their output into a migration and regenerate it when the def or this package changes; the demo's `db:write-functions` script and its test that the committed migrations match are the pattern.

Every refusal is a `SourceError` with a code and params; the grid shows the matching `errors.<code>` message from `@kikstart/filter-grid/messages`.

The translator is `src/sql.ts`. The package runs the conformance cases from `@kikstart/filter-grid/conformance` against a real database in the demo's `test:db`.
