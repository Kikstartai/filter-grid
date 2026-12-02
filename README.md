# query-grid

A composable filter and data grid for Postgres tables of any size, built on [UI SDK](https://ui-sdk.dev). A server grid declares its indexes, and they decide what it can filter and sort. With `enforceIndexes` (the default) the controls allow only what those indexes answer and the server refuses everything else; an application that opts out gets every operator, Match any, search, grouping and live summaries on its indexed fields.

Live demo: https://query-grid.vercel.app

The demo's [`/features`](https://query-grid.vercel.app/features) route walks through the grid features (several sort columns, export, selection, row open and actions, reorder and cells) over one in-memory grid, with a note on how to try each.

## Principles

1. **Index-driven.** A server grid's declared indexes are the one declaration of what it can filter and sort. While they are enforced, a filter or sort is available only when a declared index answers it, and the server refuses any other. A control the grid allows but the current query cannot use is unavailable: visible, disabled, with its reason.
2. **Composition, not a monolith.** Filtering and the grid are separate parts around one query state.
3. **Very large data sets are never a constraint.** Keyset paging everywhere, a capped count by default, and indexes enforced unless the application opts out.

## Packages

Three packages, released together at the same version.

| Package                         | Depends on                 | Holds                                                                                                                                                                                      |
| ------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@kikstart/query-grid`          | nothing                    | the core: the query contract, indexes and the index lookup, data source capabilities, URL codec, validation, availability, the stores, the data source contract. No React, no DOM, no `pg` |
| `@kikstart/query-grid-react`    | core, React, UI SDK, nuqs  | controlled base components, the provider and hooks, and the same components bound to the query state                                                                                       |
| `@kikstart/query-grid-postgres` | core, `pg` (optional peer) | the server: def validation, the SQL builder, keyset paging, one request handler, and `createPgExecutor` in `./pg`. No React; only `./pg` imports `pg`                                      |

There is one query contract, in core. The React package encodes a query with core's `encodeQuery`, the Postgres package decodes it with core's `decodeQuery`, and both validate with core's `validateQueryValues`.

| Entry point                             | Holds                                                                                                                                                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kikstart/query-grid`                  | field and query types, `OPERATORS`, `DataSourceCapabilities`, indexes and `listGridCapabilities`, URL codec, validation, actions and availability, the stores and `createBoardStore`, chips, formatting, `Limits`, problem codes, the wire result types |
| `@kikstart/query-grid/http`             | `createHttpSource`, and the protocol it shares with `createGridHandler`: route names, query parameters, the error and move bodies                                                                                                                       |
| `@kikstart/query-grid/memory`           | `createMemorySource` and `memoryCapabilities`                                                                                                                                                                                                           |
| `@kikstart/query-grid/edit`             | `validateCellValue`, `parseCellText`, `formatCellText` and `createDraftStore`, for editing (see "Editing")                                                                                                                                              |
| `@kikstart/query-grid-react`            | `QueryGridProvider`, `StaticQueryGridProvider`, the read hooks, `useCapabilities`, `useAvailabilityState`, `useQueryGridActions`                                                                                                                        |
| `@kikstart/query-grid-react/components` | the controlled base components, `QueryGridMessagesProvider`, `useMessages`, `useLocale`, `useCurrency`, the column-state API, `GridCells` and `CellRenderer`                                                                                            |
| `@kikstart/query-grid-react/ui`         | the same components, by the same names, bound to the provider                                                                                                                                                                                           |
| `@kikstart/query-grid-react/edit`       | `EditableDataGrid` and `EditButton`; the editor, the keys and the edit bar load when Edit mode first turns on                                                                                                                                           |
| `@kikstart/query-grid-react/styles.css` | layout and look for the package's own elements, on UI SDK's `--ui-*` tokens                                                                                                                                                                             |
| `@kikstart/query-grid-postgres`         | `createGridHandler`, `validateGridDef`, the SQL builder and runner, the keyset cursor, `PostgresGridDef`, `SqlExecutor`                                                                                                                                 |
| `@kikstart/query-grid-postgres/pg`      | `createPgExecutor(pool)`, the executor over a `pg` pool                                                                                                                                                                                                 |

Every symbol has one home: nothing is exported from two entry points.

## Install

```bash
npm install @kikstart/query-grid @kikstart/query-grid-react @kikstart/query-grid-postgres pg @ui-sdk/core@beta @ui-sdk/react@beta nuqs
```

React 19, UI SDK `0.1.0-beta.1` or later and [nuqs](https://nuqs.dev) 2.10 or later are peer dependencies of the React package. `pg` is an optional peer dependency of the Postgres package, needed only for `./pg`; an application with its own driver leaves it out and passes its own executor. Every package ships ESM and type declarations; the React package is compiled with the React Compiler.

Import UI SDK's stylesheet once at the app entry, then the package's, in that order:

```ts
import "@ui-sdk/core/web.css";
import "@kikstart/query-grid-react/styles.css";
```

`web.css` gives every UI SDK component its look and defines the `--ui-*` tokens. The package does not import it for you: it belongs to the app, like any other UI SDK stylesheet, and sits in `@layer ui-sdk`. Put `@layer ui-sdk;` at the top of your global stylesheet so your own rules always win.

## Quick start

Write one def per grid: its fields, its sort, its indexes, its lane field and totals, and its table. A def is plain data, so the server and the browser import the same `.ts` file, and each package reads its own slice of it, so the keys and types cannot drift. The library has no domain names of its own; the application passes its defs in.

```ts
// orders-grid-def.ts
import type { PostgresGridDef } from "@kikstart/query-grid-postgres";

export const ORDERS_GRID_DEF = {
  id: "orders",
  table: "orders",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  laneField: "status_code",
  totalFields: ["total", "item_count"],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "order_number", label: "Order", type: "integer", pinned: true },
    { key: "created_at", label: "Created", type: "datetime" },
    {
      key: "status_code",
      label: "Status",
      type: "enum",
      options: STATUSES,
    },
    { key: "customer_name", label: "Customer", type: "text" },
    { key: "total", label: "Total", type: "money" },
    { key: "item_count", label: "Items", type: "integer" },
  ],
  indexes: [
    { filter: [], sort: ["created_at"] },
    { filter: ["status_code"], sort: ["created_at"] },
    { filter: ["status_code"], sort: ["total"] },
    { text: "customer_name" },
  ],
} satisfies PostgresGridDef;
```

- **`indexes`** are what this grid can filter and sort: only a field an index names, in any position, gets a filter or a sort. `enforceIndexes` is left out, so it is true and the grid is held to what those indexes answer (see "What runs"). `enforceIndexes: false` is the opt-out: every operator of an indexed field's filter type, Match any, the search, grouping and live summaries.
- The React package reads the fields, the sort, `laneField` and the totals, and ignores `table`.
- The Postgres package reads the fields, `enforceIndexes`, the indexes, the totals and `table`.
- **Indexes are a declaration, not a build step.** The library reads them to decide what is available and ships no schema tooling: the application creates the matching indexes in its own schema, however it manages one. The demo's are plain SQL files under `apps/demo/db`.
- **Totals** sum the named number fields over the selected rows, while indexes are not enforced.
- `laneField` is the board's lane field; a board move changes it.
- The in-memory source reads the fields and `searchFields`, and ignores `enforceIndexes`, the indexes and the table: every field takes every operator and sort.
- The types are layers, each with its own name: core's `BaseGridDef` and `BaseFieldDef`, `IndexedGridDef` (the base plus `indexes`), the React package's `GridDef` and `FieldDef` (the base plus `cell`), the Postgres package's `PostgresGridDef` (indexed, plus `table` and the limits). A `BaseGridDef` passes wherever a `GridDef` is expected.
- One object means the table name is in the browser bundle, and the def file is a `.tsx` the server imports. An application that wants neither writes the layers as separate objects; the types allow both.

Serve it with one handler. The executor runs SQL; `createPgExecutor` is one over a `pg` pool.

```ts
// app/api/orders/[[...route]]/route.ts
import { createGridHandler } from "@kikstart/query-grid-postgres";
import { createPgExecutor } from "@kikstart/query-grid-postgres/pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const handle = createGridHandler({
  def: ORDERS_GRID_DEF,
  execute: createPgExecutor(pool),
  basePath: "/api/orders",
});

export const GET = (request: Request) => handle(request);
export const POST = (request: Request) => handle(request);
```

The library does not predict how long a query takes. As an optional backstop, give the database role the handler connects as a `statement_timeout` (`ALTER ROLE grid_reader SET statement_timeout = '5s'`); the handler answers a statement it cancels like any other failure.

`createGridHandler` takes a fetch-standard `Request` and returns a `Response`, so it runs under Next.js, Hono, Bun or a Worker. It answers the routes `createHttpSource` calls:

| Route              | Answers                                                                                                                                                     | From                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `GET /`            | a keyset page: `{ rows, nextCursor, hasNext }`; `limit` sets the page size                                                                                  | built in                                   |
| `GET /count`       | `{ count, capped, source }`; `exact=1` asks for the exact count                                                                                             | built in                                   |
| `GET /total`       | one result per total field: `{ field, available, sum, rows, source }` or `{ field, available: false, code, params }`                                        | built in                                   |
| `GET /facets`      | `[{ field, value, count, sums }]`, one set per field with `options`, each counted under the other filters                                                   | built in                                   |
| `GET /groups`      | group headers, with `children` for a second level                                                                                                           | built in                                   |
| `GET /limits`      | the def's limits, and the editable fields                                                                                                                   | built in                                   |
| `GET /export`      | the whole filtered result as CSV, streamed; `columns` names the fields (see "Export")                                                                       | built in                                   |
| `GET /options`     | `[{ value, label }]` for a lookup field (`field`, `query`, `value`)                                                                                         | the `options` hook                         |
| `GET /transitions` | `[[from, to]]`, for the board                                                                                                                               | `moves.transitions`                        |
| `POST /lane`       | `{ id, to }` moves one row to another lane and returns it; `to` is checked against `laneField`                                                              | `moves.change`                             |
| `POST /order`      | `{ id, after, before, lane? }` moves one row in a manual order, and with `lane` into that lane first, and returns the rows that changed (see "Row reorder") | a def with `reorderField`; `moves.reorder` |
| `POST /edit`       | `{ edits: [{ id, field, value, expected }] }` writes every cell or none and answers `{ saved: true, rows }` or `{ saved: false, failures }` (see "Editing") | the `edit` option                          |

- A refusal is a 400, a refused transition or a `move_conflict` a 409, an omitted hook or an unknown route a 404, the wrong method a 405, an aborted request a 499, and anything else a 500 that carries no detail.
- A `POST` body is read only as `application/json`, so a form posted from another site never reaches a hook.
- Every error body is `{ error, message, code, params }`. `code` and `params` are what the client renders through its messages; `message` is the code and its params as one log line. No English crosses the wire.
- `limit` is parsed: a value that is not a positive integer is a 400 `invalid_limit`, never `LIMIT NaN`, and a large one is capped at 1,000.
- Every read runs under `request.signal`, so a dropped request cancels its statement. Every response the client receives carries `cache-control: no-store` and `server-timing`.
- With `basePath` the routing is exact. Without it the last path segment picks the route.

Give the provider a source, then mount the parts. Each one reads and writes the same query state; mount as many or as few as you need.

```tsx
// orders-provider.tsx
"use client";

import { createHttpSource } from "@kikstart/query-grid/http";
import { QueryGridProvider } from "@kikstart/query-grid-react";

const ORDERS_SOURCE = createHttpSource(ORDERS_GRID_DEF, "/api/orders");

export function OrdersQueryProvider({ children }: { children: ReactNode }) {
  return (
    <QueryGridProvider def={ORDERS_GRID_DEF} source={ORDERS_SOURCE}>
      {children}
    </QueryGridProvider>
  );
}
```

```tsx
import {
  CountDisplay,
  DataGrid,
  FilterBar,
  FilterChips,
  FilterSidebar,
} from "@kikstart/query-grid-react/ui";

export function Orders() {
  return (
    <OrdersQueryProvider>
      <CountDisplay />
      <FilterBar />
      <FilterSidebar />
      <FilterChips />
      <DataGrid />
    </OrdersQueryProvider>
  );
}
```

- `createHttpSource(def, basePath)` builds its capabilities from the def, so the application passes none and the controls allow exactly what the handler accepts.
- A grid with `enforceIndexes: false` can add `<FacetPanel field="status_code" />` and `<TotalFooter />`. While indexes are enforced they render, unavailable, with their reason.
- The provider always takes a `source`. An HTTP source holds no rows, so it can sit at module scope, as above. A memory source holds its rows, so create it once per mount (`useState(() => createMemorySource(…))`).
- A source is functions and so are cells, so neither crosses from a server component to a client one: the provider module is the client boundary, and a server component composes the parts inside it. The def is plain data and may.
- `def.id` names the grid: it keys the column state and the saved views the provider keeps in `localStorage`. Pass `columnPersistence` or `viewPersistence` to keep them elsewhere, or `NO_PERSISTENCE` to keep them nowhere.

The provider keeps the query in the URL through [nuqs](https://nuqs.dev), so mount a nuqs adapter once, above it: the one for your framework, or the plain React one where there is no router.

```tsx
// app/layout.tsx
import { NuqsAdapter } from "nuqs/adapters/next/app";

<NuqsAdapter>{children}</NuqsAdapter>;
```

- **One way.** A control dispatches an action, `applyAction` checks that the capabilities can run the result, and the query store is the only writer of the URL, once per change, through nuqs. Nothing writes back: the URL never corrects the store, and the store never answers a navigation with a write.
- **Back steps through deliberate changes.** A filter, sort, view or reset pushes a history entry. Applying the search replaces the current one, throttled, so the terms tried on the way do not pile up.
- **Back, Forward and a `<Link>` to the same route come in as an action.** The provider decodes what nuqs reports with core's `decodeQuery` and replaces the query with it, but only once the value matches the real URL, which skips the half-updated value nuqs can report for one render on Back. A URL the grid cannot run becomes the default query and is left as it is; a parameter the def does not own is left alone.
- **One URL format.** The parser map is built from the keys core's `listQueryKeys` names (`f.<field>.<op>`, repeated per value; `match`; `q`; `sort`; `group`; `cursor`; `view`), and states go in and out through core's `encodeQuery` and `decodeQuery`. The server reads the same parameters with the same function.
- nuqs stays inside the provider: no hook of the package returns it, and the base components never see it. Column layout stays out of the URL.
- **Only the grid writes its keys.** Change the query or the view through the grid's actions (`dispatch`, `setView(view, "replace")`), never by setting the grid's URL keys through nuqs: a value the store did not write and the address bar does not hold yet is skipped as a half-updated one.
- `StaticQueryGridProvider` leaves the URL alone and needs no adapter. It takes the same props plus a required `queryString`, starts from it and follows it when it changes.
- Two grids on one page each take a `urlPrefix`: `urlPrefix="a"` writes `a.f.status`, `a.q`, `a.sort` and `a.view`, so neither grid reads or overwrites the other's keys. Without a prefix they would share `q`, `sort`, `cursor` and `view`.

## What runs

A server grid always declares its indexes, and they are the one declaration of what it can filter and sort: whichever way the def is set, the UI offers a filter or a sort only on an indexed field, that is, a field any index names, in any position. `enforceIndexes` on `BaseGridDef` decides how far they reach. It defaults to true.

| Indexes                     | Enforced (the default)                                                    | Not enforced (`enforceIndexes: false`)                               |
| --------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| a filter                    | only when a declared index answers that operator on that field            | every operator of an indexed field's filter type, negations included |
| a sort                      | a sort index's sort columns; a then-by follows a declared composite order | any indexed column with a value in every row, mixed directions       |
| Match any, search, grouping | unavailable                                                               | available                                                            |
| the count                   | capped at `countCap` and shown as "10,000+"; Exact count unavailable      | capped, with Exact count on request                                  |
| totals and facets           | unavailable                                                               | live and exact                                                       |
| the board's lane counts     | capped                                                                    | exact                                                                |

**Not enforced**, nothing is checked against the indexes or refused for them, and an exact count, totals, facets and groups cost what the database charges for them. Opt out for tables where that is acceptable.

**A client grid** (`createMemorySource`) declares no indexes: every field takes every operator and every sort, as if enforcement were off on every field.

One derivation in core feeds the browser and the server for all three: `enforceIndexes`, and a client grid, change the input to the `OPERATORS` lookup, never whether it runs.

**Enforced**, availability is a lookup in the `OPERATORS` table: an operator is available on a field when a declared index of one of the index types that entry names indexes that field. It is also the audit of which index answers which operator:

| Operator                                               | Filter types       | Answered by                                             |
| ------------------------------------------------------ | ------------------ | ------------------------------------------------------- |
| `equals`                                               | text, number, date | a btree `filter` column, or a sort index's first column |
| `contains`, `starts_with`, `ends_with`                 | text               | a trigram `{ text }` index                              |
| `greater_*`, `less_*`, `between`, `in_period`          | number, date       | a sort index's first column                             |
| `any_of`                                               | choice, array      | a btree `filter` column, or a GIN `{ array }` index     |
| `all_of`                                               | array              | a GIN `{ array }` index                                 |
| `blank`, `not_blank`                                   | any nullable field | a btree `filter` column                                 |
| `not_equals`, `not_contains`, `not_between`, `none_of` | as their positives | nothing: unavailable while indexes are enforced         |

- **Per field and operator, not per combination.** A filter one index answers and a sort another index answers are both available. The lookup does not predict cost and does not check the database: the declared indexes are a promise the application keeps.
- **Browser-only intent still works.** `in_period` becomes a `between` and `none_of` on fixed values becomes `any_of` the rest before the query leaves the browser, so both are available wherever the literal filter is.
- **The server checks again.** `createGridHandler` runs the same derivation and refuses with a reason code before any SQL exists, so a typed URL or an agent's request cannot run one: a filter on a field no index names whatever the setting, and while indexes are enforced anything they do not answer.

| Code                | Refused                                      |
| ------------------- | -------------------------------------------- |
| `unindexed_query`   | a filter on a field no index names           |
| `filter_unindexed`  | a filter no declared index answers           |
| `sort_unindexed`    | a sort that is no sort index's first column  |
| `then_by_unindexed` | a then-by outside a declared composite order |
| `combine_unindexed` | Match any across two or more filters         |
| `search_unindexed`  | the search                                   |
| `group_unindexed`   | grouping                                     |
| `count_unindexed`   | Exact count                                  |
| `totals_unindexed`  | totals (answered per field as unavailable)   |
| `facets_unindexed`  | facet counts                                 |

The same codes are the reasons an unavailable control shows, through `messages.reasons`. In core, `isOpIndexed(def, field, op)` is the lookup, `isQueryRunnable(def, query)` the yes or no, and `validateQueryIndexes(def, query)` the first reason a query is refused.

## Data source capabilities

The client parts read no table and no index. What they need to know about the source is one small object:

```ts
interface DataSourceCapabilities {
  holdsAllRows: boolean;
  enforcesIndexes: boolean;
  combineOr: boolean;
  canRun: (query: QueryState) => boolean;
  filterOps: Record<string, FilterOp[]>;
  groupFields: string[];
  sortFields: string[];
  thenByFields: string[];
  sortOrders: string[][];
  searchFields: string[];
}
```

- Core's `listGridCapabilities(def)` builds it from the def's indexes and `enforceIndexes`, so the controls allow exactly what the handler accepts. `createHttpSource` calls it once per source.
- `memoryCapabilities(def)` builds it for the in-memory source through the same derivation, treating every field as indexed, as if enforcement were off.
- **What may be filtered comes from the data alone.** A field def says nothing about filtering. `filterOps` names, per field, the operators the grid allows: on an indexed field, the ones its indexes answer while indexes are enforced and every operator of the field's filter type when they are not; on a client grid, every operator of every field's filter type. `canRun` then says, query by query, what can run now. An operator that cannot be used now stays in the menu, disabled, with its reason.
- Every function that decides availability takes the capabilities: the provider's URL check, `applyAction`, `listAvailability`, the sort control, the search, the facet panel and the board. `useCapabilities()` reads them in React.

## The two patterns

- **The SQL executor is a Strategy.** `SqlExecutor` is one function, `(sql, signal?) => Promise<rows>`. The runner decides what to run and hands every read the `signal` of its request, so an executor can cancel the statement of a request the client dropped; such a request is answered 499 and is not reported. `createPgExecutor(pool)` is that function over a `pg` pool: it starts each statement with a `/* qg:<uuid> */` marker and cancels through `pg_stat_activity` by that marker, never by a pid, so the cancel holds behind a transaction pooler. Any other driver, a tenant router or a read replica is a function of the same shape. A value in `sql.values` is a string or, for several values of one field, an array of strings. The client's `DataSource` is the same pattern one layer up: `createHttpSource` and `createMemorySource` are two strategies behind the same parts.
- **The defs are models the engine reads.** Fields, indexes, `enforceIndexes` and totals are plain data. The availability, the SQL, the chips and the controls are all derived from them, so the design is metadata-driven and an application can build its defs from its own configuration at runtime. The library accepts a def as input and never imports one.

## Base components

`@kikstart/query-grid-react/components` holds the components with nothing under them: props in, callbacks out, no provider, no query state, no URL and no server. A control takes `disabled` and a `reason`; an option may carry them too.

```tsx
import { DataGrid, FacetPanel } from "@kikstart/query-grid-react/components";

<FacetPanel
  label="Category"
  options={categories}
  values={selected}
  onValuesChange={setSelected}
  multiple
/>
<DataGrid
  fields={fields}
  rows={rows}
  hasNext={false}
  onEndReached={loadMore}
  loading={false}
/>
```

| Component                                                  | Takes                                                                                                                                                                                |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DataGrid`, or `DataGrid.Root` around its parts            | `fields`, `rows`, `hasNext`, `onEndReached`, `loading`; optionally `error`, `sorts` and `onSortChange`, header `filters`, column state, selection, row open, row actions and reorder |
| `ExportButton`                                             | `onExport`, `exporting`, `error`, and `disabled` with a `reason`                                                                                                                     |
| `BadgeCell`, `ListCell`, `LinkCell`, `FieldCell`           | a label and a tone, a list of items, an `href`, or a field with its value                                                                                                            |
| `CardList`                                                 | the same row window, plus `titleField`, `badgeField` and `maxColumns`; optionally selection, row open and row actions as on `DataGrid`, and `selectionActions`                       |
| `StatusBoard`                                              | generic `lanes`, `onMove(id, to, { from, index, after, before })` and `canMove(from, to)`; optionally `reorderable`, selection, row open, row actions and `selectionActions`         |
| `FilterBar`, `FilterSidebar`                               | children; the sidebar also takes `side: "start" \| "end"`, `activeCount` and `onReset`                                                                                               |
| `FieldFilter`                                              | a `field`, its `ops` (each `{ op, disabled, reason }`), the `filter` and `onFilterChange`; `loadOptions` for a lookup                                                                |
| `EqualsSelect`                                             | a `field` with `options`, `values` (`null` is blank) and `onValuesChange`; `multiple`, `blank`                                                                                       |
| `LookupFilter`                                             | the same, plus a required `loadOptions`, and `valueLabels` and `onOptionPick` for the chosen values' labels                                                                          |
| `SortControl`, `SearchFilter`                              | options or a value, and one change callback                                                                                                                                          |
| `FilterChips`                                              | `chips`, `onRemove(chipId, valueId?)`, `onReset`                                                                                                                                     |
| `FacetPanel`                                               | `options` with counts, `values`, `onValuesChange`, `multiple`                                                                                                                        |
| `ViewSwitch`, `ColumnsMenu`, `CountDisplay`, `TotalFooter` | a value and, where it changes, a callback                                                                                                                                            |

- **`DataGrid` is a compound.** `<DataGrid />` is the default composition: `DataGrid.Root` holding a `DataGrid.Toolbar` with `DataGrid.Status` and `DataGrid.ColumnsMenu`, then `DataGrid.Selection` and `DataGrid.Body`. Compose the parts yourself to drop the toolbar, move the status under the grid or put your own controls beside it; the parts share the grid's handle through `DataGrid.Root`, and a part outside one throws. The select column is part of the body.
- **Column state** (order, width, visibility, pin) is internal to `DataGrid` by default and kept nowhere. Pass `columns` and `onColumnsChange` to control it, or a `columnPersistence` (`load` and `save`, sync or async; `createLocalStoragePersistence(key)` is one) to keep the internal state somewhere.
- **`FieldFilter` takes its operators as props**, each with whether it is available and, if not, why, so the base control knows no query or source. The list editors `EqualsSelect` and `LookupFilter` are exported on their own too. The bound `FieldFilter` in `./ui` reads the operators and their availability and dispatches `setFilter` and `removeFilter`.
- **An unavailable control stays reachable.** A select or input with a reason stays focusable as read-only and carries the reason as its accessible description, so the keyboard reaches it and a screen reader reads why. A disabled option writes its reason in the item, and Exact count stays focusable while disabled. Inside a `FilterSidebar` the reason is also shown as text: the sidebar sets `ReasonDisplayContext`, which the application's own container can set too.
- **`CardList` renders a field through its cell** in `cells` when it has one, as the grid rows do: in the title, inside the badge and in the body. The card's own frame stays.
- **`CardList` fits more cards per row as the list widens**: one below 640px of its own width, two from 640, three from 1024 and four from 1440, never more than `maxColumns` (default 4). It virtualises rows of cards, so a wide list still renders only what is in view.
- **`StatusBoard`** moves a card at once and calls `onMove`. If `onMove` returns a promise that rejects, the board puts the card back. With `reorderable`, a card also moves within its lane, and `after` and `before` name its new neighbours there.
- **`./ui` holds one bound wrapper per base component, under the same name.** A wrapper reads the provider and renders the base component; none of the base component files imports a provider hook. The bound `DataGrid` has the same parts.
- **Which filters show is the layout's call, never the def's.** The bound `FilterBar` and `FilterSidebar` take `fields`, a list of field keys: the search, the default control for each of those fields in that order, then the sort. Without it they show every field the grid can filter. One grid can show three filters in its bar and eight in its sidebar. `children` replaces the lot for a fully custom layout.
- **`fields` is where the containers start.** Each container also has an Add filter menu listing every field the source can filter; checking one adds its control, unchecking removes it. The list is the container's own layout state, never the def's and not persisted. A field with an active filter, from the URL say, always shows its control, and unchecking that control also removes its filter. The base `AddFilterMenu` takes `fields` (`{ key, label }`), `shown` and `onShownChange`.

The demo's [`/components`](https://query-grid.vercel.app/components) route is these components over sixty rows in a constant and two `useState` calls.

## Localization

Every visible string and `aria-label` comes from one messages object. English is built in; with no provider a component renders English.

```tsx
import { QueryGridMessagesProvider } from "@kikstart/query-grid-react/components";

<QueryGridMessagesProvider
  locale="af-ZA"
  messages={{
    noRows: "Geen rye nie.",
    rows: ({ count, formatted, locale }) =>
      `${formatted} ${selectPlural(locale, count, { one: "ry", other: "rye" })}`,
    errors: { export_too_large: () => "Daardie uitvoer is te groot." },
  }}
>
  <Orders />
</QueryGridMessagesProvider>;
```

- `useMessages()` merges the provider's messages over the defaults, so an override names only what it changes. Base components and bound wrappers read the same object; the query provider takes no messages.
- **Plurals** go through `Intl.PluralRules`, and lists through `Intl.ListFormat`. `selectPlural(locale, count, forms)` is exported for your own messages.
- **Core and the server speak codes, never English.** An unavailable control's reason is `{ code, field, op }`; a `QueryRejected`, a failed request and an unavailable total are `{ code, params }`; a chip is data. The React package turns each into a sentence through `messages.reasons` and `messages.errors`. The application's own code, thrown from an `options` or `moves` hook as `new QueryRejected(error, code, params)`, renders through `messages.errors[code]`.
- **The locale is the app's.** `QueryGridMessagesProvider` takes `locale` (default `en`), and every count, sum, money value, date, plural and list a component renders is formatted in it, so the messages and the numbers cannot disagree. `useLocale()` reads it. A def carries no locale. A nested provider keeps the locale and the messages its outer provider set and it does not name, so an app can set the locale once and a page can add messages, or the reverse.
- **The currency is the application's, never the locale's.** `QueryGridMessagesProvider` takes `currency` beside `locale`, and a nested provider inherits it the same way; `useCurrency()` reads it. A money field's own `currency` wins over it, so two money fields of one grid can differ. With neither set, money is a plain number in the locale with two fraction digits and no symbol: nothing assumes `USD`. One field holds one currency.
- Only English ships.

The demo's [`/localized/af`](https://query-grid.vercel.app/localized/af) route is the in-memory grid in English, Afrikaans and Arabic. Each language is a full `QueryGridMessages` object, a locale and the application's own labels translated in its def; the Arabic page runs right to left and takes all six plural forms. Typing a message set as `QueryGridMessages`, not as overrides, makes the compiler name every key a translation lacks.

## Right to left

The components follow the page's direction. Nothing is configured.

- Pinned columns, the select column and virtual rows are placed with `inset-inline-start`; the stylesheet uses logical properties throughout.
- A column resize reads the direction when the gesture starts: in a right-to-left grid the handle sits on a header's left edge, dragging left widens the column, and the arrow keys swap.
- Column reorder, the roving focus and the drawer come from UI SDK and already mirror. `FilterSidebar` takes `side: "start" | "end"`.
- Every piece of text a component renders is isolated with `<bdi>`, so a left-to-right value inside a right-to-left grid keeps its own order.

The demo's [`/rtl`](https://query-grid.vercel.app/rtl) route is the orders grid under `dir="rtl"`.

## Several values per field

Filters are AND-combined unless Match any is on. Within one filter, `any of` takes several values.

- A list filter is `{ field, op: "any_of", values }`. In the URL its key repeats: `?f.status_code.any_of=paid&f.status_code.any_of=shipped`.
- The SQL is `t.status_code = ANY($1::text[])` with one array parameter; one value stays `= $1`. Nothing is concatenated.
- A list takes at most `maxValues` values, 20 unless the field says otherwise. Core validates it, `applyAction` refuses to pass it, and the server refuses it with `too_many_values` and the cap in `params`.
- Every index takes several values on its filter fields, and every list editor takes several values.
- A list editor is a UI SDK Select in `multiple` mode, or a Combobox with chips for a lookup field. `FilterChips` shows one chip per filter, listing its values, each with its own remove button.
- The board shows one lane per selected value of its lane field.
- The in-memory source matches any of the values.

## Operators

A filter is `{ field, op, … }`, and `op` is a key of one table, `OPERATORS` in core. Each operator has a value, the filter types it applies to and the index types that answer it; a field's filter type follows from its def (an array; a choice: options, a lookup, an enum, a boolean or an id; a date; a number; otherwise text). Nothing adds an operator list to a field def: what a field takes is `listFieldOps(field)`, and which of those are available comes from the indexes and `enforceIndexes` (see "What runs").

| Op                 | Text         | Number           | Date         | Choice    | Array   |
| ------------------ | ------------ | ---------------- | ------------ | --------- | ------- |
| `equals`           | equals       | equals           | on           | –         | –       |
| `not_equals`       | not equals   | not equals       | not on       | –         | –       |
| `contains`         | contains     | –                | –            | –         | –       |
| `not_contains`     | not contains | –                | –            | –         | –       |
| `starts_with`      | starts with  | –                | –            | –         | –       |
| `ends_with`        | ends with    | –                | –            | –         | –       |
| `greater_than`     | –            | greater than     | after        | –         | –       |
| `greater_or_equal` | –            | greater or equal | on or after  | –         | –       |
| `less_than`        | –            | less than        | before       | –         | –       |
| `less_or_equal`    | –            | less or equal    | on or before | –         | –       |
| `between`          | –            | between          | between      | –         | –       |
| `not_between`      | –            | not between      | not between  | –         | –       |
| `in_period`        | –            | –                | in period    | –         | –       |
| `any_of`           | –            | –                | –            | any of    | any of  |
| `none_of`          | –            | –                | –            | none of   | none of |
| `all_of`           | –            | –                | –            | –         | all of  |
| `blank`            | blank        | blank            | blank        | blank     | blank   |
| `not_blank`        | not blank    | not blank        | not blank    | not blank | –       |

| Value     | Operators               | In the query                   | In the URL                                  |
| --------- | ----------------------- | ------------------------------ | ------------------------------------------- |
| one value | equals … less_or_equal  | `{ value }`                    | `f.total.greater_than=500`                  |
| a pair    | between, not_between    | `{ min, max }`                 | `f.total.between=100..900`                  |
| a list    | any_of, none_of, all_of | `{ values }`, `null` for blank | `f.owner.any_of=glen&f.owner.any_of=_empty` |
| a preset  | in_period               | `{ preset }`                   | `f.created_at.in_period=last-7-days`        |
| none      | blank, not_blank        | `{}`                           | `f.note.blank=`                             |

- **Blank.** `blank` and `not_blank` exist on a field the def marks `nullable`, as `IS NULL` and `IS NOT NULL` (an array's `blank` also holds an empty one). `null` in an `any_of` list is "or blank": `?f.assignee.any_of=glen&f.assignee.any_of=_empty` for "Glen or nobody", as `(assignee = ANY($1) OR assignee IS NULL)`, a choice the list shows as `(blank)`.
- **None of.** On a field with a fixed list of values `none_of` is intent: the URL keeps it, `?f.status_code.none_of=cancelled`, and when the query runs it becomes `any_of` the remaining values (and blank, on a nullable field), so the server sees an ordinary `= ANY` and an option added later is included. It is not available when nothing would remain or the remaining list would pass `maxValues`. On a lookup `none_of` is `(col <> ALL($1) OR col IS NULL)`, while indexes are not enforced.
- **Periods.** `in_period` names Today, Yesterday, Last 7 days, Last 30 days, This month, Last month or This year, resolved when the query runs to whole days in the viewer's time zone with both ends included. The labels are `messages.datePresets`.
- `none_of` on fixed values and `in_period` are intent the browser resolves. `toLiteralQuery(def, query, now)` turns both into literal filters, `withLiteralFilters` does it around a data source at fetch time, and both built-in sources are wrapped. The server never sees either and refuses both with `literal_required`; an operator the field's filter type does not take is `invalid_op`.
- **A negation keeps a blank cell.** `not_equals`, `not_between`, `not_contains` and `none_of` match a row whose field is blank. A range is written as its two outer sides, `(col < $1 OR col > $2 OR col IS NULL)`, never as `NOT (…)`.
- **A day.** On a `datetime` field a day means the whole of it: `equals 2026-03-01` is that day's two ends, `greater_than` is past its last instant and `less_than` short of its first. A full instant compares exactly.
- **Text.** `contains`, `starts_with` and `ends_with` ignore case (`ILIKE`, with the value's `%` and `_` escaped); `equals` and `not_equals` compare the exact text, so `equals` on a field in an index's `filter` is `name = $1` on that index. A field may carry several filters: `?f.name.contains=invoice&f.name.not_contains=draft`.
- **One control per field.** The operator select lists what the grid allows for the field; one it cannot use now is listed, disabled, with its reason. The value editor follows the operator's value: a list is the select or the lookup, one value a number input, a date picker or a text input, a pair two of them, a preset the period select, and `blank` nothing. Changing the operator keeps what it can of the value.
- **Chips** read as a sentence: `Total greater or equal R 500,00`, `Created between 2026-03-01 and 2026-03-31`, `Name starts with “inv”`, `Note blank`, `Status any of:` with a removable chip per value. The words are `messages.ops.<filterType>.<op>` and `chipOne`, `chipPair`, `chipList`, `chipNone`.
- **A query holds up to 20 filters** (`FILTER_MAX`); the server refuses more with `too_many_filters`.
- **The in-memory source** runs every operator.

### Text and array indexes

Two types of filter have an index of their own, declared as members of `indexes`:

```ts
export const FILES_GRID_DEF = {
  id: "files",
  table: "files",
  fields: FILE_FIELDS,
  indexes: [
    { filter: [], sort: ["created_at"] },
    { filter: ["folder_id", "deleted_at"], sort: ["created_at"] },
    { text: "name" },
    { array: "tags" },
  ],
  defaultSort: [{ field: "created_at", direction: "desc" }],
} satisfies GridDef & PostgresGridDef;
```

- **`{ text: "name" }`** declares a trigram GIN index on one text column (`CREATE INDEX … USING gin (name gin_trgm_ops)`). While indexes are enforced it makes `contains`, `starts_with` and `ends_with` available on that field. The filter keeps the grid's order and keyset paging.
- **`{ array: "tags" }`** declares a GIN index on one array column (`CREATE INDEX … USING gin (tags)`). While indexes are enforced it makes `any of` (`&&`) and `all of` (`@>`) available on that field.
- **They cost a write each.** A GIN index is written on every insert and on every update of its column. Declare one for the fields people filter by text, not for every text field.
- **Blank has no index type of its own.** `blank` and `not_blank` on a field in an index's `filter` are answered by that index, like `deleted_at` above. A field a scope holds blank is usually one (see "Scopes"). There are no partial indexes.
- `validateGridDef` checks all three index types against the fields: a text index on a plain text field, an array index on an array field.

## Field types

| Type       | Holds                        | Filter type                | In a row         |
| ---------- | ---------------------------- | -------------------------- | ---------------- |
| `id`       | a uuid                       | choice                     | string           |
| `text`     | text                         | text (choice with options) | string           |
| `enum`     | one of `options`             | choice                     | string           |
| `integer`  | a whole number               | number                     | number           |
| `decimal`  | a number with a fraction     | number                     | number           |
| `money`    | minor units, with a currency | number                     | number           |
| `boolean`  | true or false                | choice                     | `true`, `false`  |
| `date`     | a calendar day, with no time | date                       | `"2026-03-01"`   |
| `datetime` | an instant                   | date                       | an ISO timestamp |
| `array`    | a list of text values        | array                      | `string[]`       |

The filter type picks the operators (see "Operators"). A field with `options` or a `lookup` is a choice whatever its type, except an array.

- In Postgres `boolean`, `date`, `decimal` and `array` are `boolean`, `date`, `numeric` and `text[]`.
- **A boolean** is a choice field with the two values `true` and `false`. Its control is a select worded by `messages.booleanTrue` and `messages.booleanFalse`, and its cell and chip read the same words.
- **A date** is a day everywhere: the URL, the SQL parameter (`$1::date`) and the row all hold `2026-03-01`. A period on a date field resolves to the viewer's calendar days. A `datetime` compares instants, and its day-wide operators are that day's two ends.
- **An array** takes `any of` (`tags && $1::text[]`), `all of` (`tags @> $1::text[]`), `none of` and `blank`, never an equality. Its list editor is the select when the field has `options`, or the lookup when it does not; the in-memory source lists the values its rows hold.
- **A decimal crosses the wire as a number**, like an integer, so it is exact to 15 significant digits. That covers `numeric(10, 2)` and its kin; a column that needs more is not a `decimal` field.
- A row value is a `GridValue`: `string | number | boolean | string[] | null`. A cell in `cells` takes that type.

## Scopes

A scope is a filter the user did not choose and cannot see: the folder a file list is showing, the Bin, the collection a product list belongs to.

```tsx
<QueryGridProvider
  key={folderId}
  def={FILES_GRID_DEF}
  source={source}
  scope={{
    filters: [
      { field: "folder_id", op: "any_of", values: [folderId] },
      { field: "deleted_at", op: "blank" },
    ],
  }}
>
  <FilterBar />
  <FilterChips />
  <DataGrid />
</QueryGridProvider>
```

- A `QueryScope` holds `filters`, in the same shape as the query's.
- **It is ANDed into every read**: the page, the count, the totals, the facets, the groups and the export. `withScope(source, scope)` is the wrapper the provider applies; an application that builds its own stores calls it itself. It is built on `mapSourceQueries`, which lists every member of a data source that takes a query, so a wrapper of your own that rewrites queries cannot miss one.
- **It is never the user's.** The query, the URL, the chips and the active-filter count hold only what the user picked. A scoped field has no control, no URL key and is no group, so the page's address bar cannot widen the scope either. A request written by hand still can: see the last point.
- **It decides what runs.** The capabilities answer for the scoped query, so a scope needs an index like any filter: the scope's fields sit in the `filter` of the indexes the grid uses.
- **Match any is withdrawn** while a scope is set. It would OR the scope with the user's filters.
- **Lookup options are not scoped.** `fetchOptions` takes a field and a search text, never the query, so a lookup under a scope may list a value no row in the scope has.
- **A scope is read once**, like the def. A grid whose scope changes is another grid: give the provider a `key`, as above, and it starts again with the new scope and the same URL.
- A scope is a convenience, not access control: the request still carries the filter, so the rows a user may not read are the handler's and the database's to refuse.

## Renamed since 0.4.0

| 0.4.0                                                                      | Now                                                                                          |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `QueryState.contains`, `equals`, `ranges`                                  | `QueryState.filters`, a list of `{ field, op, … }`                                           |
| `_empty`, `_not_empty`, `!value`                                           | `null` in an `any_of` list, `blank`, `not_blank`, `none_of`                                  |
| range flags `minExclusive`, `maxExclusive`, `exclude`, `preset`            | `greater_than`, `less_than`, `not_between`, `not_equals`, `in_period`                        |
| `setContains`, `clearContains`, `setEquals` and the other per-type actions | `setFilter`, `removeFilter`, `removeFilterValue`                                             |
| `capabilities.containsFields`, `equalsFields`, `rangeFields`               | `capabilities.filterOps`                                                                     |
| `ContainsFilter`, `RangeFilter`, the `≠` toggle                            | one `FieldFilter` per field                                                                  |
| `CONTAINS_MAX_LENGTH`, `isContainsField`                                   | `TEXT_MAX_LENGTH`, `isTextField`                                                             |
| index `{ equals, sort, then }`, `range: true`, `multi: false`              | `{ filter, sort }`; a number or date `sort[0]` answers ranges; `any_of` takes several values |
| a `cell` on a field                                                        | a `cells` map on the layout, each taking `(value: GridValue, row)`                           |
| `f.x=v`, `r.x=a..b`                                                        | `f.<field>.<op>=<value>`; the old keys are ignored                                           |
| `Cursor.sortValue` (one value)                                             | `Cursor.sortValues` (one per sort column)                                                    |
| `Offers`, `OpOffer { offered }`, `listOffers`, `OfferTarget`               | `Availability`, `OpAvailability { available }`, `listAvailability`, `AvailabilityTarget`     |
| `OfferContext`, `createOfferStore`, `useOfferContext`                      | `DataSourceCapabilities`, which every availability function takes; `useCapabilities`         |
| `useOffers`, `useOfferState`, `OfferState`                                 | `useAvailability`, `useAvailabilityState`, `AvailabilityState`                               |
| `useReorderOffer`, `ReorderOffer`, reorder mode `"held"`                   | `useReorderAvailability`, `ReorderAvailability`, reorder mode `"unavailable"`                |
| the `qg-header-sort-held` class                                            | `qg-header-sort-unavailable`                                                                 |
| `listCapableOps`                                                           | `listAllowedOps`                                                                             |
| `getIndex`, `planQuery`, the capabilities from indexes alone               | `isOpIndexed`, `isQueryRunnable`, `validateQueryIndexes`, `listGridCapabilities(def)`        |
| `SqlExecutor` taking settings before the signal                            | `(sql, signal?) => rows`                                                                     |
| `limits` on `createGridHandler`                                            | `pageLimit`, `countCap`, `exportLimit` and `editLimit` on `PostgresGridDef`                  |
| move SQL written by the handler                                            | `moves.change` and `moves.reorder`, the application's own                                    |

The query-cost planner, its tiers, its time limits and the schema tooling were removed rather than renamed; [`docs/SIMPLIFY.md`](docs/SIMPLIFY.md) records the decisions, and the archived trigger-maintained count tables are in [`docs/future/AGGREGATES.md`](docs/future/AGGREGATES.md). Still to come while indexes are enforced: grouping, a smarter Match any (an OR whose every term an index answers) and a search over trigram-indexed fields. A URL written before the operator model is ignored and the grid opens on its default query.

## Limits

Four numbers bound what the server does. They live on `PostgresGridDef`, each with a default from core's `DEFAULT_LIMITS`:

| Limit         | Default | Bounds                                                                       |
| ------------- | ------- | ---------------------------------------------------------------------------- |
| `pageLimit`   | 200     | the page size when a request names none (a request is still capped at 1,000) |
| `countCap`    | 10,000  | the capped count, shown as "10,000+" above it                                |
| `exportLimit` | 50,000  | the rows one export may send; 0 turns export off                             |
| `editLimit`   | 500     | the cells one save may write                                                 |

```ts
export const ORDERS_GRID_DEF = {
  id: "orders",
  table: "orders",
  countCap: 50_000,
  exportLimit: 0,
  // …
} satisfies PostgresGridDef;
```

- Leaving one out keeps its default. `validateGridDef` and `createGridHandler` refuse a value that is no positive integer; `exportLimit` alone may be 0.
- They are set per grid, on the server. The browser holds no copy: a capped count says it is capped, an export refusal carries the limit, and `GET /limits` (`source.fetchLimits`, `useLimitsState()`) answers all four, with the editable fields when the handler has the `edit` option.
- `PAGE_LIMIT_MAX` (1,000), the search length and the identifier length stay fixed.

## Grouping

`?group=status_code` groups the grid by one field; `?group=status_code,channel` nests a second level under it. Grouping is available while indexes are not enforced and on a client grid; while they are enforced it is unavailable with `group_unindexed` (grouping under enforced indexes is a future addition).

- **Headers** are one live `GROUP BY` over the filtered rows, of one level or both, with each group's count and every total. A lookup field's label is read in the same statement; an empty value is its own group; past 200 groups (`GROUP_LIMIT`) the list is cut and says so.
- **Any choice or text field** can group (`capabilities.groupFields`).
- **Rows** load per group. Opening a group starts a keyset row store for the query with that value added, the same row store a board lane uses; a collapsed group loads nothing, and each open group has its own Load more.
- `DataGrid` takes `groups`, and renders header rows, the rows of open groups and a load-more row in the one virtual list. The bound `DataGrid` builds them from `createGroupStore`. `GroupControl` is the select that sets the field, in the default filter bar after the sort.
- **Two levels.** `GroupControl` gets a Then select beside the group select once a group is chosen; it sets `group[1]` with `setSubgroup` (`null` clears it), and the chips show one group chip per level. A parent header is indented one step less than its children and toggles them without reading anything; closing a parent keeps its leaves' rows. A third level is refused.
- **Averages.** A group header shows each total's sum and its average, the sum over the group's count.
- The count and the totals in the page header stay the query's own.

## Sorting by several columns

A sort is one list of up to three columns (`SORT_MAX` is 3): `QueryState.sort` is `[{ field, direction }, …]`, first column first. The def's `defaultSort` is the same list, so a grid can start sorted by status, then due date. The URL holds every column (`?sort=item_count.desc,total.desc`) and leaves the sort out when it is the default order.

```ts
indexes: [
  { filter: [], sort: ["created_at"] },
  { filter: [], sort: ["item_count", "total"] },
],
```

- **Indexes not enforced:** any indexed column with a value in every row sorts, and a further column may run either way. A nullable or an array field is never a sort column on a server grid, and neither is the key.
- **Indexes enforced:** a column sorts when it is a sort index's first column, and a further column follows a declared composite order. An index with several `sort` columns declares that order: one btree over the filter columns, the sort columns and the key, read forward or backward, so every column runs the same way. `item_count desc, total desc` and `asc, asc` are that index's; `desc, asc` is not.
- **A client grid** sorts by any fields, each its own way, with no limit.
- **The key breaks ties the first column's way**, in Postgres and in memory, so the two page identically. A page is one row comparison over the whole sort key, `(item_count, total, id) < ($1, $2, $3)`, or spelled out column by column when the directions mix.
- **A column only a composite index sorts brings the rest of its order.** Clicking Items on the demo sorts by Items, then Total: `capabilities.sortOrders` lists the declared orders and `setSort` reaches them.
- **Headers show the order.** A sorted header carries its direction and, with more than one, its place (1, 2, 3). Click sorts by that column alone. Shift+click adds it as the next column, turns it, then removes it. A column the grid cannot sort by now is a disabled button with its reason; a column that can never sort is a plain label.
- **The sort control** in the filter bar has a Then by select beside it, with a direction button per chosen column. The sort chip reads `Sort: Items ↓, then Total ↓`.
- **A default order** starts the grid and comes back from Reset, the sort chip's clear (`resetSort`) and every fallback. While indexes are enforced it must run one way and be an index with no filter on exactly those columns, or `validateGridDef` refuses it.
- Actions: `setSort` replaces the sort, `addSort` adds or turns a column, `removeSort` drops one, `resetSort` returns to the default order. `Availability.thenBy` lists the columns that may be added now, and `capabilities.thenByFields` the ones that ever can.

## Export

`GET /export` streams the whole filtered result as CSV: the query's filters, sort and scope, every row, not the loaded pages.

```tsx
import { DataGrid, ExportButton } from "@kikstart/query-grid-react/ui";

<DataGrid.Root>
  <DataGrid.Toolbar>
    <DataGrid.Status />
    <ExportButton />
    <DataGrid.ColumnsMenu />
  </DataGrid.Toolbar>
  <DataGrid.Body />
</DataGrid.Root>;
```

- **Bounded by `exportLimit`**, 50,000 rows by default, set on the def. Before the first page is read the result is counted up to the limit, and an export over it is a 400 `export_too_large` with the limit in `params`.
- **Streamed in keyset pages** of 1,000 by `walkExportPages`. Nothing is buffered on the server, and a deep page costs what the first does.
- **The columns** are the `columns` parameter, field keys in order; the bound `ExportButton` sends the visible columns in their current order. Without it every field that is not hidden is sent. An unknown column is a 400.
- **The cells** are plain values: money in major units (`1234.56`), a date as stored, an option as its label, a list joined with commas. The header row is the field labels. The file is UTF-8 with a byte order mark and CRLF line ends. Every text cell is quoted and a number is not.
- **Formula cells are neutralised.** A text cell that starts with `=`, `+`, `-`, `@` (after any spaces, and in their full-width forms), a tab or a carriage return is led by an apostrophe, so a spreadsheet shows it and never runs it. Quoting every text cell means no list separator of any locale can split one into a cell that starts that way. A number the encoder formatted itself keeps its sign; an option label is text, whatever its field's type.
- **It can be turned off.** `exportLimit: 0` on the def makes `/export` a 404. An export is the one read that costs what it sends: at the default limit it is one count and up to 50 page reads on one request. An application that serves the handler in public sets the limit to what it will pay for, or to zero.
- **The button** is disabled with its reason when the count is known to be over the limit, shows a refusal beside it, and downloads `<def.id>.csv`. `useQueryGridActions().fetchExport(columns?)` returns the same text for the application's own button.
- **A client grid exports from memory**, with no limit.
- **A scope is honoured**: `fetchExport` is one of the reads `mapSourceQueries` wraps.
- **Another format is the application's.** Core has no dependencies, so there is no Excel or PDF here. On the server, `walkExportPages(def, execute, query, signal)` yields the same bounded pages of rows for a route with its own encoder; in the browser, `encodeCsv`, `formatExportValue` and `listExportFields` are the pieces the CSV is made of.

## Selection and bulk actions

The grid selects rows. The application reads the selection and puts its bulk actions in the selection bar.

```tsx
function ArchiveSelected() {
  const selection = useRowSelection();
  const { clearSelection } = useQueryGridActions();
  return (
    <Button
      onClick={async () => {
        await archive(selection);
        clearSelection();
      }}
    >
      Archive
    </Button>
  );
}

<DataGrid.Root>
  <DataGrid.Selection>
    <ArchiveSelected />
  </DataGrid.Selection>
  <DataGrid.Body />
</DataGrid.Root>;
```

- `useRowSelection()` is `{ type: "none" }`, `{ type: "rows", ids }` or `{ type: "matching", query, scope, count, capped }`.
- **Everything matching is the query, never ids.** When every loaded row is selected and more match, the bar shows `Select all 620 000 rows that match`. The selection is then the query and the scope, for the application to run its action over on the server with the same filters.
- **No extra query.** The count shown is the one the page already has, read from the count store only while a selection is up. Selecting sends nothing.
- Deselecting one row of an everything-matching selection leaves the loaded rows by id. A new query clears the selection. `clearSelection()` clears it from the application.
- The base `DataGrid` takes `onSelectionChange({ ids, allMatching })`, `matchingCount` (the text of that button) and `selectionKey` (a change clears the selection). `DataGrid.Selection` is the bar, hidden while nothing is selected, and its children are the application's actions.
- **The card list and the board select too.** Each card has a check; Shift extends a selection, and Space on a card in the list toggles it. They take the same `onSelectionChange`, `matchingCount` and `selectionKey`, and their bar holds `selectionActions`. The bound `CardList` and `StatusBoard` write the provider's one selection, so `useRowSelection()` and a bulk action work the same in all three views; switching views clears it. On the board, everything matching is the grid's query across every lane.

## Row open and row actions

```tsx
<DataGrid
  rowHref={(row) => `/orders/${row.id}`}
  onRowOpen={(row) => router.push(`/orders/${row.id}`)}
  rowActions={(row) => (
    <>
      <MenuItem value="edit">Edit</MenuItem>
      <MenuItem value="delete">Delete</MenuItem>
    </>
  )}
  onRowAction={(value, row) => run(value, row)}
/>
```

- **Open.** The open target is the first visible column the grid renders itself (a field with a cell of the application's in `cells` is skipped): a link with `rowHref` (so a middle click and a new tab work), a button with `onRowOpen` alone. With both, a plain click calls `onRowOpen` and anything else follows the link. Enter on any cell of the row opens it. A `rowHref` that is no web or same-site address is not rendered as a link.
- **Actions.** `rowActions(row)` returns UI SDK `MenuItem`s. The grid adds one trailing column, sticky at the inline end, with a trigger per row and one UI SDK Menu for the whole grid, so the menu's keyboard, typeahead, dismissal and focus return are UI SDK's. Shift+F10 or the menu key on a cell opens that row's menu, and a right click anywhere on a row opens it at the pointer. Without `rowActions` a right click keeps the browser's own menu. `onRowAction(value, row)` runs the chosen item; a returned promise keeps the item pending.
- The triggers are named for their row (`Actions for 566601`) through `rowLabel`, which defaults to the first visible column. One trigger is in the tab order, on the row that holds the grid's tab stop, and the same goes for the reorder handles.
- A link or a button inside a cell keeps its own click: a press on one does not start a cell range.
- **The card list and the board** take the same `rowHref`, `onRowOpen`, `rowActions`, `onRowAction` and `rowLabel`. The card's title is the open target and each card has an actions trigger, with one Menu per view. The cards are one tab stop: the arrows move between them, Enter opens the focused card, and Shift+F10 or the menu key opens its actions. On the board Space still lifts a card to move it, and a press on a card's check, title or actions button never starts a drag.
- The package ships no row form and no delete dialog: the callbacks are the seam. Cells edit in place (see "Editing").

## Row reorder

Drag any row by its handle to put it in your own order, filtered or not, and the order is saved. The keyboard works too: Space on the handle picks the row up, the arrows move it, Home and End send it to an end, Space drops it and Escape puts it back.

```ts
export const STAGES_GRID_DEF = {
  id: "stages",
  reorderField: "position",
  defaultSort: [{ field: "position", direction: "asc" }],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "name", label: "Name", type: "text" },
  ],
} satisfies BaseGridDef;
```

- **`reorderField`** names a hidden decimal column. It is no field: never shown, filtered or exported, and nothing is added to `fields`. A def without it has no reorder at all.
- **Manual order is the sort `reorderField` ascending**, labelled "Manual order" in the sort menu and the chip. Every other sort ignores the column. The def implies the index `{ filter: [], sort: [reorderField] }` (`listGridIndexes`), so manual order is available while indexes are enforced.
- **The handle has three modes.** Ready (manual order) drags. Under any other sort it looks enabled and reads "Switch to manual order": pressing it switches the sort, keeps that row in view and puts focus on its handle. Unavailable (grouped, or a source that cannot sort by the column) is disabled with the reason; under a group the column is gone.
- **A move names its neighbours.** The grid sends `{ id, after, before }`: the row goes right after its upper neighbour in the whole table, or right before its lower one for a top drop. `placeBetween` in core gives the halfway value, rounded to `ORDER_DIGITS` significant digits so the float8 a page reads prints back to the value stored and a keyset cursor lands on its row.
- **Postgres: the write is the application's.** `POST /order` checks the body, then calls `moves.reorder(move)`, which writes the new order value and returns the rows it changed; no changed row is a 409 `move_conflict`. The application keeps a `numeric` column and its `(column, id)` index in its own schema. The demo's `moveOrderRank` in [`apps/demo/src/core/orders/orders-moves.ts`](apps/demo/src/core/orders/orders-moves.ts) is one statement that locks the neighbour, reads the next row from the index, writes the halfway value, and spreads the few rows packed in a gap that has run out.
- **In memory**, rows with no value are numbered after the last one on load, in key order, and a gap that runs out numbers the whole list again.
- The grid moves the row at once. Moves are saved one after another, a save that fails reloads the rows and says so, and no page loads during a drag.
- The base `DataGrid` takes `onRowReorder(move)`, `reorder: { mode, reason, error }` and `onReorderSwitch(row)`. `useReorderAvailability()` gives the bound grid's mode and the sentence for an unavailable one.

### Manual order in board lanes

With a `laneField` and a `reorderField`, the board's lanes are in manual order, whatever the grid's sort, like cards on a Trello board. Drag a card up or down its lane, or press Space, the arrows and Space, and the order is saved; a card dropped into another lane takes the place it was dropped at.

- **The def implies the index `{ filter: [laneField], sort: [reorderField] }`** beside the plain reorder index. When the lane queries cannot run in manual order, the lanes keep the query's sort, or the default sort when the lanes cannot run that, and a card moves between lanes only.
- **A move within a lane** is the grid's `RowMove` to `POST /order`. The order is one column across the table, and the new value sits halfway between the card and its neighbour in the whole table, so it lands in the right place in the lane.
- **A move into another lane** is `POST /order` with `lane`. The handler calls `moves.change` first, so every lane change runs the application's own checks and side effects (an authorization, an audit row, an `updated_at`) however the card was moved, and the hook's refusal is the answer. Then it calls `moves.reorder` for the place. A move into an empty lane has no neighbour, so it is `POST /lane` alone. Without `moves` a lane is a 404.
- **`move_conflict`.** A move whose row or neighbour is gone is one 409 `move_conflict` with no params, so the answer says nothing of which rows exist. The client never allows a move the transitions forbid, so this only means what the user saw was out of date: the grid reloads its rows, the board reloads both lanes, and both say the rows changed.
- **Lane counts** are one count per lane: capped while indexes are enforced, exact when they are not.
- `createBoardStore` reports `reorderable`, and the bound `StatusBoard` passes it on; the board's help text then says a card can change its place.

## Editing

Press Edit, change cells like a spreadsheet, then Save or Cancel. Edits are drafts in the browser until Save sends them all in one request, and the server writes all of them or none. Text cells edit today; the behaviour, the keys and the plan for the other editors are in [`docs/EDITING.md`](docs/EDITING.md). The demo's [`/editing`](https://query-grid.vercel.app/editing) route runs it over rows held in the browser.

```tsx
import { EditableDataGrid, EditButton } from "@kikstart/query-grid-react/edit";

<EditableDataGrid>
  <DataGrid.Toolbar>
    <DataGrid.Status />
    <EditButton />
  </DataGrid.Toolbar>
  <DataGrid.Body />
</EditableDataGrid>;
```

```ts
const handle = createGridHandler({
  def: TASKS_GRID_DEF,
  execute,
  edit: {
    fields: ["title", "note"],
    authorize: async (edits, request) => [],
  },
});
```

- **Opt-in.** Editing is behind `./edit` in core and in React. A grid that only reads imports none of it, and `EditableDataGrid` fetches the editor, the keys and the edit bar the first time Edit mode turns on. Without the handler's `edit` option `POST /edit` is a 404.
- **The server decides what edits.** `edit.fields` are the editable fields, returned by `GET /limits`; the browser never allows an edit the server would refuse. The key and the manual-order field are never editable. `authorize` returns the cells it refuses, each with a code. Without it, anyone who can reach `POST /edit` can write any row's editable fields, so put the application's own access check in front of the route or in `authorize`.
- **The lane field** edits only when the handler has both `moves` and `edit.authorize`, and only along `moves.transitions`. A lane edit is one `UPDATE` and never calls `moves.change`, so `authorize` is where the application's own lane rules run.
- **In memory.** `createMemorySource(def, rows, { editable })` edits its own rows with the same checks and conflicts.
- **One request, all or none.** Every cell is checked against the def before any SQL. One statement then locks the rows in key order, compares each cell with the value the user saw, and updates only if every one still matches. A failed save writes nothing and names each cell with a code: `conflict` (with the value it now holds), `not_editable`, `unknown_row`, `transition_refused` or a check's code such as `required`.
- **Bounded.** A save holds at most `editLimit` cells, 500 by default. It touches that many rows by primary key, so its time does not grow with the table.
- **Edit mode** is in the URL as `edit=1`, only on the grid view, and never in a saved view. Grouping and manual order are unavailable while it is on.
- **Querying comes first.** While drafts exist the rows, count, totals and facets hold still. In Edit mode every query control is unavailable with the reason "Leave Edit mode to change this." Back or Forward leaves Edit mode and discards the drafts, and the grid says how many; a link to another page asks first, and closing the tab gets the browser's warning.
- **Measured.** `bun run --filter demo lag` types and tabs across rows on the production build, at normal speed and at 4x CPU slowdown, and writes [`apps/demo/lag/lag-report.md`](apps/demo/lag/lag-report.md).

## Saved views

A saved view is a name, the grid's query string (filters, Match, group, search, sort and the `view` key) and its column state (order, width, visibility, pin). The bound `SavedViews` saves the current state under a name, lists the grid's views, applies, renames and deletes them, and marks the applied one **Modified** once any of those parts differs from it, with **Save over** to keep the change.

```tsx
import { SavedViews } from "@kikstart/query-grid-react/ui";

<SavedViews />;
```

- **One grid, many views.** Views are kept per `def.id`, and a name is unique within a grid, ignoring case and outer spaces. A taken or blank name is refused with `view_name_taken` or `view_name_blank`, shown from `messages.viewNameProblems`.
- **The application owns the storage.** The provider keeps views through a `ViewPersistence` (`load` and `save(views)`, sync or async), like `ColumnPersistence`. The default is `localStorage` under `query-grid:<id>:views`; pass `viewPersistence` to keep them in a database, or `NO_PERSISTENCE` to keep them for the session only. What `load` returns goes through core's `normalizeSavedViews`, so a stored list from an older version cannot break the grid.
- **Applying is an ordinary change.** `applyView` decodes the stored query string with the same codec as the URL and replaces the query store with a push, so Back returns to the state before it. A view the grid cannot run falls back like a URL it cannot run, and then shows as Modified.
- **The applied view is session state.** It is not in the URL. On load the first saved view equal to the current state counts as applied.
- Core holds the model (`addSavedView`, `renameSavedView`, `removeSavedView`, `overwriteSavedView`, `validateViewName`, `isViewModified`, `getMatchingView`, `normalizeSavedViews`); `useSavedViews()` and the actions `saveView`, `applyView`, `renameView`, `deleteView` and `saveOverView` serve a control of your own. The base `SavedViews` in `./components` takes `views`, `appliedId`, `modified` and the callbacks.

## Row numbers

`rowNumbers` on `DataGrid` adds a "#" column that numbers the rows 1, 2, 3 in the current view, under any sort and filter, counting on as keyset pages load. It is a layout choice, not the def: computed in the browser, never stored, sorted, filtered or exported. In manual order it is each row's place and follows a drag at once.

## Cells

A field renders through the layout's cell for it when there is one. Cells live apart from the def, in a browser-only `GridCells` map, and go to the bound `DataGrid`, `CardList` and `EditableDataGrid` as `cells`:

```tsx
// orders-cells.tsx
import type { GridCells } from "@kikstart/query-grid-react/ui";

export const ORDERS_CELLS: GridCells = {
  status_code: (value, row) => <StatusBadge value={value} />,
};

<DataGrid cells={ORDERS_CELLS} />;
```

A cell is a function of the value and the row, because the grid is virtualized and draws plain elements per row. Keep the map a module constant, as above: a new object each render redraws every visible cell. Without one, `render` picks a ready-made cell:

| `render`  | Shows                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| (none)    | the value formatted by its type: text, date, date and time, money, Yes / No                                |
| `"badge"` | the value's label in a badge, toned by `tones[value]`: `neutral`, `info`, `success`, `warning` or `danger` |
| `"list"`  | an array as the first three items and `+2` for the rest                                                    |

- `BadgeCell`, `ListCell`, `LinkCell` and `FieldCell` are exported from `./components` for a cell of your own, and `createLinkCell((value, row) => href)` makes a link cell. Only a web, mail, phone or same-site address becomes a link; anything else is shown as text.
- `render` and `tones` are plain data on the field, so a def built from configuration can carry them; a cell is a function, so it lives in `cells`.
- The badge tones are tints of `--ui-primary` and `--ui-destructive`; restyle `.qg-badge[data-tone]` for a palette of your own.
- The row link, the reorder handle and the actions menu are the grid's own columns, not renderers.

## Styling

Two stylesheets, one set of tokens.

- **`@ui-sdk/core/web.css`** styles every UI SDK component the package renders: Select, Combobox, Date Picker and its calendar, Number Input, Input, Popover, Drawer, Checkbox, Segmented Control and Button. It reads about 36 `--ui-*` custom properties: background, foreground, muted, border, input, primary, destructive, ring, radius, spacing, font size and fonts.
- **`@kikstart/query-grid-react/styles.css`** covers only what `web.css` does not: the grid, its rows, cells, header and resize handle, the card list, the board, the chips, the facets, the count and total, and the layout of the filter bar and sidebar. It defines no tokens of its own; it reads the same `--ui-*` properties. The look of UI SDK components is left to `web.css`: the only rules that touch them size the controls inside the filter bar and flatten the buttons the package uses as facets, header sorts, pins and chip removers. Every selector sits inside `:where()`, so it has no specificity and any rule of yours wins.
- Layout the grid cannot work without (sticky and absolute positioning, widths, flex) is inline.
- **The small-screen layout is opt-in.** Give a wrapper around the parts `container: qg-layout / inline-size`. When that container is under 40rem, the chips and the facet panel each become one row that scrolls sideways, the grid toolbar puts its status on a row of its own, and the board's columns snap one at a time. The filter drawer fills the screen under a 40rem viewport with no opt-in. Which filters stay on the bar at that size is the application's layout: the demo keeps search and sort and leaves the rest to the drawer.

So a restyle is mostly repointing tokens. This is the whole stylesheet behind the demo's [`/restyled`](https://query-grid.vercel.app/restyled) route, 33 lines, with nothing changed in the package:

```css
.restyled {
  --ui-background: light-dark(#fffbeb, #1c1408);
  --ui-foreground: light-dark(#0f172a, #fef3c7);
  --ui-muted: light-dark(#fde68a, #451a03);
  --ui-muted-foreground: light-dark(#475569, #fcd34d);
  --ui-border: light-dark(#0f172a, #fef3c7);
  --ui-input: light-dark(#0f172a, #fef3c7);
  --ui-primary: light-dark(#0f172a, #fde68a);
  --ui-primary-foreground: light-dark(#fffbeb, #1c1408);
  --ui-ring: light-dark(#f59e0b, #92400e);
  --ui-ring-border: light-dark(#0f172a, #fef3c7);
  --ui-radius: 0;
  --ui-font-size: 0.75rem;
  --ui-font-sans: var(--font-mono);
  background: var(--ui-background);
  color: var(--ui-foreground);
  font-family: var(--ui-font-sans);
}

.restyled .qg-header-cell {
  background: var(--ui-foreground);
  color: var(--ui-background);
  text-transform: uppercase;
}

.restyled .qg-row {
  border-bottom-style: dashed;
}

.restyled .qg-header-sort[data-sorted],
.restyled .qg-header-sort[data-sorted] .qg-icon {
  color: var(--ui-ring);
}
```

The demo site wears kikstart's brand the same way: [`apps/demo/src/app/globals.css`](apps/demo/src/app/globals.css) points fifteen `--ui-*` tokens at kikstart's colours, radius and Geist fonts, and nothing else. The packages ship no brand.

To go further than tokens, target the hooks:

- Every UI SDK part carries its `data-slot` (`select-trigger`, `drawer-content`, `calendar-day`) and state attributes (`data-open`, `data-highlighted`, `data-disabled`, `data-checked`).
- The package's own elements carry stable `qg-` classes (`qg-row`, `qg-cell`, `qg-header-cell`, `qg-chip`, `qg-facet`, `qg-card`, `qg-board-card`) and the grid's state attributes (`data-active`, `data-selected`, `data-pinned`, `data-unavailable`).

### Dark mode

The package has no theme of its own: it follows the application's `--ui-*` tokens, so it is dark wherever they are. `web.css` already gives every token a light and a dark value with `light-dark()` and `color-scheme: light dark`, so with no tokens of your own it follows the system. An application with its own palette writes its tokens the same way and sets `color-scheme` to pick the theme; a light-only app sets `color-scheme: light` on `:root`. The grid also uses `--ui-primary` as a text colour, for a sorted header and an active pin, so pick a primary that reads at 4.5:1 on `--ui-background` in each theme as well as under `--ui-primary-foreground`.

The demo starts on the system theme, and a Light / Dark toggle in the header overrides it from then on. Its tokens are `light-dark()` pairs, `:root[data-theme="light"]` and `:root[data-theme="dark"]` each set only `color-scheme`, and a one-line script in `<head>` copies the stored choice onto `<html>` before the first paint. No component carries a dark-mode rule, and the `/restyled` palette above has its own dark pair.

## Using the hooks alone

The hooks in `@kikstart/query-grid-react` are complete without `./ui`. Build your own controls on them:

```tsx
"use client";

import {
  useRowsState,
  useAvailability,
  useQueryGridActions,
  useQueryState,
} from "@kikstart/query-grid-react";

function StatusButtons() {
  const query = useQueryState();
  const availability = useAvailability();
  const { dispatch } = useQueryGridActions();
  const status = ORDERS_GRID_DEF.fields.find(
    (field) => field.key === "status_code",
  );
  return (
    <div>
      {status?.options?.map((option) => (
        <button
          key={option.value}
          disabled={
            !availability.filters.status_code?.some(
              (entry) => entry.op === "any_of" && entry.available,
            )
          }
          aria-pressed={query.filters.some(
            (filter) =>
              filter.field === "status_code" &&
              filter.op === "any_of" &&
              filter.values.includes(option.value),
          )}
          onClick={() =>
            dispatch({
              type: "setFilter",
              filter: {
                field: "status_code",
                op: "any_of",
                values: [option.value],
              },
            })
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Rows() {
  const { loadMore } = useQueryGridActions();
  const { rows, hasNext } = useRowsState();
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.id}>{row.order_number}</li>
      ))}
      <li>
        <button disabled={!hasNext} onClick={loadMore}>
          More
        </button>
      </li>
    </ul>
  );
}
```

| Hook                                              | Gives                                                                                                                                                                |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useQueryState`                                   | the query                                                                                                                                                            |
| `useAvailability`                                 | which filters, sorts, then-by columns, groups, Match any, search, Exact count, totals and facets are available now                                                   |
| `useCapabilities`                                 | the source's `DataSourceCapabilities`                                                                                                                                |
| `useAvailabilityState`                            | whether one control is available, and the sentence that says why not                                                                                                 |
| `useRowsState`                                    | the loaded rows and paging status                                                                                                                                    |
| `useCountState`, `useTotalState`, `useFacetState` | count, total and facet counts, each fetched only once something reads it                                                                                             |
| `useFilterChips`                                  | one entry per active filter and the sort: the chip as data, and its labelled item                                                                                    |
| `useColumns`                                      | column order, widths, visibility and pinning, and the laid-out columns                                                                                               |
| `useGridView`                                     | the current view                                                                                                                                                     |
| `useLimitsState`                                  | the server's limits and editable fields                                                                                                                              |
| `useRowSelection`                                 | the selected row ids, or everything matching as the query and scope with its count                                                                                   |
| `useReorderAvailability`                          | the reorder mode (ready, switch or unavailable) and, when unavailable, the sentence that says why                                                                    |
| `useQueryGridActions`                             | every change: `dispatch`, `loadMore`, `requestExact`, `setView`, `rememberLabel`, `loadOptions`, `moveRow`, `fetchExport`, `clearSelection`, `reorderRow`, `setEdit` |

The hooks read; `useQueryGridActions()` changes. The stores behind them are not part of the public surface.

Without React at all, core is the whole model: `createQueryStore(def, capabilities, initial)`, `createRowStore(query, source, pageSize)`, `createCountStore`, `listAvailability(def, query, capabilities)` and `applyAction(def, query, action, capabilities)` are plain functions over an emitter, and `query.dispatch(action)` applies an action against the source's capabilities. For the application's own export, `useQueryState()` is the query, `useColumns().layout` the visible columns in order, and `walkExportPages(def, execute, query)` on the server yields every page of the result by keyset, refused first when it is over `exportLimit` (`walkGridPages` is the same walk with no limit).

## The in-memory data source

`createMemorySource(def, rows, options?)` from `@kikstart/query-grid/memory` runs the same parts and hooks over rows already loaded in full. It filters, sorts, counts and totals in JavaScript. It declares no indexes: every field takes every operator and sort, as if enforcement were off on every field, through the same derivation in core, and every group and summary is available, with several values per field, and the facet counts follow every other filter. The def's `searchFields` lists the fields the search looks in; without it there is no search. The source reports every move between lanes as allowed; an application that restricts them passes `transitions` to `StatusBoard`.

```tsx
import { createMemorySource } from "@kikstart/query-grid/memory";

const source = createMemorySource(TASKS_GRID_DEF, rows);

<QueryGridProvider def={TASKS_GRID_DEF} source={source}>
```

A source carries its own capabilities. Create it once per mount, because it holds its rows. It is meant for small lists: up to a few thousand rows. Every change filters and sorts the whole array, which is instant at 400 rows (the demo's [`/memory`](https://query-grid.vercel.app/memory) route) and still under a frame at 5,000. Past that, serve the table through Postgres.

## Design as built

[`docs/DESIGN.md`](docs/DESIGN.md) holds the design layer by layer. The points below are the ones an application meets.

### Field defs and indexes

One field description drives the grid and the filters. Core's `BaseFieldDef` carries `key`, `label`, `type`, `options`, a `lookup` for large option lists, `maxValues`, `nullable`, a `currency` on a money field, `grouping: false` on an integer that names a row rather than counts, and layout hints (`width`, `pinned`, `hidden`, `wrap`). A cell of the application's lives apart from the def, in the layout's `cells`. A core `BaseGridDef` is an `id`, the fields, the default order (`defaultSort`, a list of one to three sort columns), `enforceIndexes`, the lane field, the total fields, `searchFields`, `reorderField` and `key`, the field that names a row (`id` when left out); `readRowKey(def, row)` reads it. On a Postgres grid the key field's name is its column. A field says nothing about filtering.

An index is the unit the lookup reads, and the indexed fields are every field an index names:

```ts
// A btree over the filter columns, the sort columns and the key.
interface SortIndexDef {
  filter: string[];
  sort: string[];
}
// A GIN trigram index on one text column.
interface TextIndexDef {
  text: string;
}
// A GIN index on one array column.
interface ArrayIndexDef {
  array: string;
}
type IndexDef = SortIndexDef | TextIndexDef | ArrayIndexDef;
```

The demo's orders grid enforces its indexes and declares eleven sort indexes and one text index; its manual order adds two more, implied by `reorderField: "rank"`:

| Index                                           | Columns                                  |
| ----------------------------------------------- | ---------------------------------------- |
| no filter, sort `created_at`                    | `(created_at, id)`                       |
| no filter, sort `total`                         | `(total, id)`                            |
| `status_code =`, sort `created_at`              | `(status_code, created_at, id)`          |
| `status_code =`, sort `total`                   | `(status_code, total, id)`               |
| `customer_id =`, sort `created_at`              | `(customer_id, created_at, id)`          |
| `region =`, sort `created_at`                   | `(region, created_at, id)`               |
| `channel =`, sort `created_at`                  | `(channel, created_at, id)`              |
| `assignee =`, sort `created_at`                 | `(assignee, created_at, id)`             |
| `status_code =`, `region =`, sort `created_at`  | `(status_code, region, created_at, id)`  |
| `status_code =`, `channel =`, sort `created_at` | `(status_code, channel, created_at, id)` |
| no filter, sort `item_count`, then `total`      | `(item_count, total, id)`                |
| text match on `customer_name`                   | `gin (customer_name gin_trgm_ops)`       |
| manual order, whole and per status              | `(rank, id)`, `(status_code, rank, id)`  |

`validateGridDef` rejects a sort index with no sort, one that sorts on a nullable or an array field, filters on an array field, puts a field in both lists, names the key in its sort, repeats a field or orders by more than `SORT_MAX` columns; a text index on a field that is not plain text and an array index on one that is not an array; an index declared twice and a field the def lacks. While indexes are enforced it requires an index `{ filter: [], sort }` whose `sort` is exactly the `defaultSort` fields, in order, all one way. It also checks the key, the search fields, the reorder column, the lane field, the totals, the currencies and the limits.

### The UI allows only what runs

Every bound control renders from `listAvailability(def, query, capabilities)` and writes through `applyAction`, which refuses an action whose result the capabilities cannot run. While indexes are enforced, choosing sort `total` leaves only the filters an index on `total` answers beside it per field, and choosing a status leaves the sorts a status index supports. An unavailable control carries its reason code, rendered through the messages: as its accessible description, and as text in the sidebar. `enumerateReachableStates` walks the same two functions from the default query, and a test asserts that, while indexes are enforced, availability matches `OPERATORS` for every operator and index type.

### The server refuses the rest

Every runner function calls `assertDeclared` before any SQL exists: an operator outside the field's filter type, a browser-only operator, a value outside its type, too many values or filters, an undecodable cursor, and anything `validateQueryIndexes` names (a field no index names, and while indexes are enforced anything they do not answer), throws `QueryRejected`, which carries a code and params and which `createGridHandler` returns as a 400. Values are bound parameters; identifiers come only from the def and must be plain. A page is capped at 1,000 rows per request whatever the client asks for.

### Keyset paging

A page is `SELECT … FROM orders t WHERE <filters> AND (t.<sort>, t.id) < ($a, $b) ORDER BY t.<sort> DESC, t.id DESC LIMIT n + 1`; with further sort columns the comparison and the `ORDER BY` hold them all, before the key, spelled out column by column when the directions mix. The extra row says whether a next page exists and never reaches the client. There is no offset anywhere, so a deep page costs the same as the first. Timestamps cross the wire as microsecond ISO strings so a cursor round-trips exactly. `walkGridPages` is the same loop as an async generator, and `walkExportPages` is that walk behind the export limit.

### Search

While indexes are not enforced, the search is `(<columns joined with spaces>) ILIKE '%term%'` over the def's `searchFields`, ANDed with the filters, in the grid's order and keyset paging. Its cost follows the database; a trigram index over the same expression is the application's choice. While they are enforced the search is unavailable (`search_unindexed`). The in-memory source searches the same fields in JavaScript.

### Counts and totals

- The count runs inside `LIMIT countCap + 1` and shows `10 000+` above the cap.
- Indexes not enforced: Exact count runs a `count(*)` on request; totals are one `sum` per total field over the filtered rows, with the average, the sum over the row count, beside it; facets are one `GROUP BY` per field with `options`, each under the other filters, never its own.
- Indexes enforced: Exact count and facets are refused and each total answers unavailable with `totals_unindexed`, so `TotalFooter` shows the reason per field.

### Query state

`createQueryStore` is one external store in core holding the filters, the combinator, the search, the sort, the group, the keyset cursor and the view. `QueryGridProvider` creates it from the URL and builds the stores beside it that subscribe to it: the row store (`createRowStore`), the count, the total, the facet counts and the lookup labels from core, and the column state. Each starts fetching only when a part subscribes. Every store is `createStore` over one emitter, read through `useSyncExternalStore`; no component holds a copy of the query, and the base components never see a store.

### Parts

| Part                                                       | Reads                                                                       | Writes                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------- |
| `FilterBar` (`SearchFilter`, `FieldFilter`, `SortControl`) | query, availability, capabilities                                           | filters, sort                                     |
| `FilterSidebar`                                            | query, availability, with each reason shown                                 | filters, sort                                     |
| `FilterChips`                                              | query                                                                       | clears one filter, the sort, or everything        |
| header sort and filter controls                            | query, availability                                                         | sort, filters                                     |
| `FacetPanel`                                               | query, availability, the facet counts of its `field`                        | that field's filter                               |
| `CountDisplay`                                             | count store                                                                 | exact-count request                               |
| `TotalFooter`                                              | total store                                                                 | –                                                 |
| `DataGrid`, `ColumnsMenu`                                  | row store, query, column state                                              | sort, filters, column state                       |
| `DataGrid.Selection`, `ExportButton`                       | the grid's selection, the count; the query, the visible columns, the limits | the selection; nothing: it downloads a file       |
| `CardList`                                                 | row store                                                                   | –                                                 |
| `StatusBoard`                                              | query, one keyset row store and one count per lane                          | the lane and place of one row, through the server |
| `ViewSwitch`                                               | view                                                                        | view                                              |

The table is the bound wrappers in `./ui`. Each renders the base component of the same name from `./components` with props read from the provider.

### Controls

Every control is a UI SDK component: Select, in `multiple` mode where a field takes several values (status, region, channel, sort), Combobox with async options and chips (the customer picker), Date Picker in range mode (created), Number Input (total range), Input (search), Popover (header filters, Columns menu), Drawer (filter sidebar), Checkbox (column visibility, select all), Menu (row actions), Segmented Control (view switch) and Button. The package holds no primitives of its own, no native `<select>` or date input, no Tailwind and no table library.

### Grid

- UI SDK supplies the behaviour: `createVirtualizer` (measured variable heights, `onEnd` loads the next keyset page), `createGridFocus` and `createCellRange` (arrows, Home/End, Page keys, Shift ranges, copy as TSV across unmounted rows), `createSelection` (row checkboxes, Shift extends, select all loaded), `createReorder` (column headers and, on a manually ordered list, rows, by pointer and keyboard), `createMenuController` (one actions menu for every row) and `bindDrag` (column resize).
- One part per row; cells are plain elements bound to the focus registry from the row's `bind`.
- Column state is one small array, `{ key, width, visible, pinned }[]`. The base grid holds it itself unless it is given `columns` and `onColumnsChange`; under the provider it lives in one store, so the grid and a `ColumnsMenu` mounted elsewhere share it. It persists through an application-supplied `ColumnPersistence` (`load` and `save`, sync or async); under the provider `localStorage` is the default, keyed by `def.id`, and `NO_PERSISTENCE` turns it off. It is restored after mount, so the server render and the first client render agree.
- Saved views live in a second store beside the column store, persisted through a `ViewPersistence` keyed the same way. Each holds the query string and the column array, so modified is one string and one array compared; applying goes through the query store, never the URL.
- Pinned columns and the select column are `position: sticky` on `inset-inline-start`; the header row is sticky to the top. The Columns menu shows, hides and pins.
- **Header menu.** Each header has a menu button: sort ascending or descending, add to or remove from the sort, pin or unpin, hide, and Filter… when the grid passes a header filter for the column (it opens in a popover on the header). A sort the grid cannot use now is listed disabled with its reason, the same as the header's sort button. One UI SDK Menu serves every header.
- **Quiet headers.** A header's sort arrow and menu button show on hover or focus inside it. A sorted column keeps its arrow, a filtered column its button, and a touch screen (`hover: none`) shows them all.
- **Cut-off cells.** A cell whose text is cut off shows its full value in a UI SDK Tooltip on hover and on keyboard focus. One tooltip serves the grid, opened from listeners on the scroller, so no cell gets a part of its own.
- Every mutable UI SDK object is read through `useSyncExternalStore` or a part's `state` / `children` function.

### Column resize

The handle on a header's inline-end edge is a focusable `separator`. `bindDrag` tracks the pointer with a 3 px threshold and Escape to cancel. One pure rule serves pointer and keyboard: the new width is the start width plus the delta, clamped to 60–600 px, with the delta's sign and the arrow keys flipped when the grid runs right to left. Arrow keys on the focused handle step 10 px, 50 px with Shift, and Escape restores the width the gesture started from.

### Status board

The base `StatusBoard` knows lanes, `onMove` and `canMove` and nothing else. The bound one is one lane per value of the def's `laneField`, each lane the grid's query with that value added (`getLaneQueries`), so while indexes are enforced it runs only where the lane filter is indexed. Each lane is its own keyset row store behind its own virtualiser, with its own count. Core's `createBoardStore(def, source, laneQueries)` owns the lane row stores, loads the transitions once per source and moves a row between two lanes; `useQueryGridActions().moveRow(board, move)` runs the move, patches the grid's own row store and reloads the count, the totals and the facet counts. The wrapper only renders. `createTransfer` moves a card by pointer or keyboard; `accepts` reads the transitions, so a lane a card cannot move to is skipped, and a drop outside the lane the card is shown in puts it back. A drop posts to the handler, which calls the application's `moves.change`, and a refused transition is a 409.

## Decisions

| Decision                                                                                                     | Why                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A server grid's indexes are the one declaration of what it filters and sorts, enforced by default            | Predicting a query's cost needs the database's statistics; indexes the application declares, and a flag it sets per grid, are honest and testable |
| Availability is one derivation over the `OPERATORS` lookup, for enforced, not enforced and client grids      | The same table drives the menus, the server and the tests, so the UI cannot offer what the server refuses                                         |
| The library ships no schema tooling and checks no database                                                   | The application already owns its schema; a declared index is a promise the application keeps, and a role `statement_timeout` is its backstop      |
| Moves are the application's callbacks                                                                        | A lane change or a reorder carries the application's own rules, audits and side effects; the library checks the body and leaves the write         |
| Limits are per grid, on the def                                                                              | Two grids on one handler process can differ, and the browser reads them from responses instead of assuming a copy                                 |
| A negation keeps a blank cell                                                                                | Not between, not contains, not equals and none of all mean "anything but", and a blank cell is anything but                                       |
| Text equality and is not compare the exact text                                                              | Lowering a column would take its plain index out of use                                                                                           |
| A scope is a wrapper around the data source, read once                                                       | The server needs nothing new, the user's query stays the user's, and a grid under another scope is another grid with its own rows                 |
| Blank mixes with real values in an `any_of` list                                                             | `col = ANY(…) OR col IS NULL` stays one clause; `not_blank` is an operator of its own                                                             |
| `none_of` on fixed values and `in_period` are rewritten in the browser                                       | The server needs nothing new, and the literal filter is one an index can answer                                                                   |
| Limits are set on the server and sent to the browser                                                         | A cap the browser assumed would drift from the one the server enforces                                                                            |
| The contract lives in one React-free core that both other packages import                                    | The encoder and the decoder cannot drift, and the server installs no React                                                                        |
| The object a source describes itself with is `DataSourceCapabilities`                                        | The flags and field lists describe the source, not queries, and every availability function takes it                                              |
| Core and the server send codes and params, never sentences                                                   | The words belong to the app's language, and only the React package knows it                                                                       |
| Base components take props and know no query                                                                 | They are usable for any list, and the constraint is one layer on top instead of a condition inside every part                                     |
| An unavailable control stays focusable with its reason as its description                                    | A keyboard or screen reader user learns why, as a pointer user does from the visible reason                                                       |
| A nullable column is never a sort                                                                            | The NULL-safe keyset predicate is an `OR`, which loses the index range scan on a deep page                                                        |
| A composite order is answered by an index only when every column runs the same way                           | One btree read forward or backward gives one direction                                                                                            |
| An export is counted up to its limit before the first page is read                                           | A refusal has to be a status and a code, and a response that has started streaming can only stop                                                  |
| The export limit is a row count the server sets                                                              | An export costs what it sends: the limit is the longest request the application will hold open                                                    |
| A CSV text cell that starts like a formula is led by an apostrophe                                           | A spreadsheet runs `=`, `+`, `-` and `@` cells; the apostrophe is the form the spreadsheets themselves show as text                               |
| Everything matching is selected as the query, not as ids                                                     | The ids of 620,000 rows are a query the page never needed; the filter already names them, and the application's action runs it on the server      |
| The row actions are one UI SDK Menu for the grid, with a trigger a row                                       | One menu instance a row costs frames while scrolling; a controller with the row as its payload keeps UI SDK's keyboard and focus                  |
| A manual order is a hidden decimal column, and a move writes the halfway value to one row                    | A move then costs one indexed read and one write at any table size; renumbering is left to the rare gap that runs out                             |
| Clearing a filter falls back: same sort, then the default sort, then the default query                       | The result must stay a query the grid can run                                                                                                     |
| The URL carries the cursor the row store starts from                                                         | A view is shareable; changing a filter or sort resets it                                                                                          |
| A filter, sort or view change is a new history entry; the search replaces the current one                    | Back should undo the last deliberate change, not every search term tried on the way                                                               |
| URL state goes through nuqs, inside the provider only                                                        | Back, Forward, router navigations and throttled writes are a library's job; the parsers sit on core's codec, so the server still reads one format |
| The filter sidebar is a non-modal Drawer                                                                     | The grid stays in view and usable while filters change                                                                                            |
| Grid rows use a behaviour-driven `role="checkbox"` cell, not a Checkbox per row                              | One primitive instance per row costs frames; selection is UI SDK's `createSelection` either way                                                   |
| The exact count is opt-in, per request                                                                       | It never runs on the request path, and while indexes are enforced it never runs                                                                   |
| UI SDK components keep UI SDK's own stylesheet; the package styles only its own elements, on `--ui-*` tokens | A consumer restyles by repointing one set of tokens instead of overriding the package's selectors                                                 |
| The package is compiled with the React Compiler and ships no `useMemo`                                       | A consumer's compiler does not reach into `node_modules`                                                                                          |

## Cost at scale

- **Indexes enforced:** every request is one statement the declared indexes answer: an indexed keyset page, a count bounded by `countCap`, an export refused past `exportLimit`. A deep page costs what the first does.
- **Indexes not enforced:** an exact count, totals, facets, groups, Match any, a negation or a search cost what the database charges for them. Opt out with `enforceIndexes: false` for tables where that is acceptable, and set a role `statement_timeout` as a backstop.
- **Indexes cost storage and writes.** Each insert maintains every index plus the primary key, and each change of an indexed column rewrites the indexes that carry it. Declare an index because a screen needs it, never one per column.
- **Several values per field.** `= ANY` has no single index order to read: the database either walks the sort index and filters, or collects the matches from the equality index and sorts them. Where a page is slow on your data, lower the field's `maxValues`.
- **Moves and edits** write what the application's callback writes, and an edit save touches at most `editLimit` rows by primary key.

## Develop

```bash
bun install
```

```bash
bun run typecheck
```

```bash
bun run lint
```

```bash
bun run test
```

```bash
bun run dev
```

The demo needs `apps/demo/.env.local` holding `QUERY_GRID_DATABASE_URL`, a direct Postgres 18 connection string (see `apps/demo/.env.example`). It serves on port 3040. Its orders grid enforces its indexes (it omits `enforceIndexes`) and has `reorderField: "rank"`; the tasks and editing grids are in-memory sources. Its schema and indexes are plain SQL files under `apps/demo/db`.

| Script (`bun run --filter demo …`) | What                                                                                                                                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db:setup`                         | the schema and indexes, then the seed (620,000 orders and 30,000 customers by default)                                                                                                                                 |
| `db:migrate`                       | the schema and indexes, one statement at a time, no seeding                                                                                                                                                            |
| `test`                             | def validity and the control enumeration (no database)                                                                                                                                                                 |
| `test:db`                          | every declared index stands in the database, the orders grid with indexes enforced and not, every operator's SQL, cancellation, moves and edits                                                                        |
| `e2e`                              | the browser suite against `next start` on port 3040 (or `E2E_PORT`): refusals, counts, filters, grid, sort columns, export, selection, row open and actions, reorder, views, board, right to left, theme, layout shift |
| `lag`                              | the editing lag script on the production build, at normal speed and at 4x slowdown; writes `lag/lag-report.md`                                                                                                         |

`e2e` needs a production build (`bun run build`) and starts `next start` itself unless one is already listening; run `bunx playwright install chromium` once. Board moves write to the database, so they run after every read-only test.

`bun run test` also runs each package's own tests: core's actions, URL codec, validation, the index lookup and the availability over it, the board and the in-memory source; the postgres package's def validation, SQL builder, handler and executor; and the React package's column rules, a standalone mount of every base component, and the messages.

## Releasing

The three packages are released together at one version, core first because the other two depend on it by exact version. Each is built and packed from its own folder; `prepack` builds `dist` and copies the LICENSE beside it. Core also takes this README; the other two carry their own.

```bash
npm login
```

```bash
npm org ls kikstart
```

```bash
cd packages/query-grid && npm publish --access public
```

```bash
cd packages/query-grid-postgres && npm publish --access public
```

```bash
cd packages/query-grid-react && npm publish --access public
```

The `@kikstart` scope must exist on npm first: create the `kikstart` organisation at <https://www.npmjs.com/org/create>, or publish under a user scope by changing each `name`. To cut a later version, bump `version` in all three `package.json` files and the `@kikstart/query-grid` dependency in the other two, commit, tag `v<version>` and publish again in the same order.

Before a release, run every check: `bun run typecheck`, `bun run lint`, `bun run test`, `bun run --filter demo test:db`, `bun run build` and `bun run --filter demo e2e`.

## Licence

MIT. See [LICENSE](LICENSE).
