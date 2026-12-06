# @kikstart/filter-grid-postgrest

A filter-grid source over PostgREST (Supabase, the Neon Data API, or your own). `createPostgrestSource(def, client, options)` turns a grid def and a PostgREST client into `GridFunctions` over one view or table. The client is typed by its shape, so `@supabase/postgrest-js` or a Supabase client fits without the package depending on either. Auth belongs to the application: a client that sends its own token is a client.

```ts
import { PostgrestClient } from "@supabase/postgrest-js";
import { createPostgrestSource } from "@kikstart/filter-grid-postgrest";

const client = new PostgrestClient(DATA_API_URL, { fetch: fetchWithToken });

const functions = createPostgrestSource(ORDERS_GRID_DEF, client, {
  relation: "orders_grid",
  changeLane: { rpc: "move_order_lane" },
  reorderRow: { rpc: "move_order_rank" },
  transitions: {
    relation: "order_status_transitions",
    from: "from_code",
    to: "to_code",
  },
  lookups: {
    customer_id: {
      relation: "order_customers",
      value: "value",
      label: "label",
    },
  },
});
```

- **Filters, the search and the keyset** are core's `Condition` (`buildQueryCondition`, `buildKeysetCondition`), printed in PostgREST's filter syntax; the package decides syntax only.
- **Rows** page by keyset over the sort columns and the key (core's `listOrderKeys`). The cursor is this source's own: hand it back only to the same source.
- **The search** is one `or` per word, ANDed: `ilike` on the text fields and `eq` on the number fields the word parses as.
- **count** asks PostgREST for an exact count (`Prefer: count=exact`) and clamps it to core's `COUNT_CAP` (10,000), marking it capped when it goes over; Exact count leaves it unclamped. **laneCounts** is one aggregate grouped by the lane field, each lane clamped to the cap the same way. An estimate is never used: the planner's guess can sit under the cap when far more rows match. The database's statement timeout bounds a slow count as `query_timeout`. **totals** (the exact decimal sum), **facets** (one aggregate per named field) and **groups** read aggregates, so the API must allow them (`db-aggregates-enabled`).
- **groups** are counted, ordered and cut by the database, one level per request: one aggregate read ordered by `count()` then the value (core's `GROUP_KEEP_ORDER`) with a limit of `GROUP_LIMIT + 1`, so the extra row says the list was cut, and a second read for the blank rows, since PostgREST groups null and empty text apart. Expanding a parent asks again under its filters.
- **export** is one capped count and one read: a count past core's `EXPORT_CEILING` (lowered with `exportCeiling`) refuses with `export_too_large` before any row is read, and otherwise every row is read with `limit` the ceiling, which needs the Data API's maximum rows at 10,000 or more.
- **Text** orders by the column's collation, which PostgREST cannot override: declare a sortable text column `COLLATE pg_c_utf8`. A text match holding `*` is refused with `unsupported_character`, since PostgREST reads every `*` as a wildcard.
- **Moves**: `changeLane` runs an RPC `(id, to)`; `reorderRow` runs an RPC `(id, after, before, lane)`; `transitions` reads a relation of allowed pairs. Core checks the ids first, and the functions refuse `unknown_row`, then `move_conflict`, then `transition_refused`, as the other sources do. **Edits** run only through an RPC `(edits)`, so the database checks them.
- **options** answer a field labelled by another column from the relation named in `lookups`, in label order; a field labelled by itself lists its distinct values from the grid relation. A list of `values` reads all their labels in one request (`in.(…)`).
- **Refusals**: a function that raises its code as the message and its params as JSON in the detail reaches the grid as that code and those params. A statement timeout (`57014`) is refused as `query_timeout` with `statementTimeoutMs`, as the SQL source refuses one; the source checks no index list, so the database's timeout decides what is too expensive.
- **Limits**: core's page clamp, count cap and export ceiling only shape the requests this source sends; anyone holding the token can send others. An application that exposes a role to the public sets a statement timeout on that role and a maximum-rows cap on the API, so the database and the API bound what the role can ask.

The translator is one file, `src/postgrest.ts`. The conformance cases from `@kikstart/filter-grid/conformance` run against the demo's Data API in its `test:db`.
