# query-grid

A composable filter and data grid for very large Postgres tables, built on [UI SDK](https://ui-sdk.dev). You declare the indexes your indexes serve. The controls allow exactly those, and the server refuses everything else.

Live demo: https://query-grid.vercel.app

The demo's [`/features`](https://query-grid.vercel.app/features) route walks through the grid features (several sort columns, export, selection, row open and actions, reorder, cells and stored defs) over one in-memory grid, with a note on how to try each.

## Principles

1. **The UI reflects what the data layer can do.** A filter, sort or combination is available only when an index answers it fast, and the server refuses any other.
2. **Composition, not a monolith.** Filtering and the grid are separate parts around one query state.
3. **Very large data sets are never a constraint.**

## Packages

Three packages, released together at the same version.

| Package                         | Depends on                | Holds                                                                                                                                                                               |
| ------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kikstart/query-grid`          | nothing                   | the core: the query contract, indexes and data source capabilities, URL codec, validation, availability, row stores, the board, the data source contract. No React, no DOM, no `pg` |
| `@kikstart/query-grid-react`    | core, React, UI SDK, nuqs | controlled base components, the provider and hooks, and the same components bound to the query state                                                                                |
| `@kikstart/query-grid-postgres` | core                      | the server: def validation, the SQL builder over the declared indexes, keyset paging, index and aggregate DDL, and one request handler. No React, no `pg` either                    |

There is one query contract, in core. The React package encodes a query with core's `encodeQuery`, the Postgres package decodes it with core's `decodeQuery`, and both validate with core's `validateQueryValues`.

| Entry point                             | Holds                                                                                                                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kikstart/query-grid`                  | field and query types, `DataSourceCapabilities`, indexes and `gridDefCapabilities`, URL codec, validation, actions and availability, the stores and `createBoardStore`, chips, formatting, problem codes, the wire result types |
| `@kikstart/query-grid/http`             | `createHttpSource`, and the protocol it shares with `createGridHandler`: route names, query parameters, the error and move bodies                                                                                               |
| `@kikstart/query-grid/memory`           | `createMemorySource` and `memoryCapabilities`                                                                                                                                                                                   |
| `@kikstart/query-grid/edit`             | `validateCellValue`, `parseCellText`, `formatCellText` and `createDraftStore`, for editing (see "Editing")                                                                                                                      |
| `@kikstart/query-grid-react`            | `QueryGridProvider`, `StaticQueryGridProvider`, the read hooks, `useAvailabilityState`, `useQueryGridActions`                                                                                                                   |
| `@kikstart/query-grid-react/components` | the controlled base components, `QueryGridMessagesProvider`, `useMessages`, `useLocale`, `useCurrency`, the column-state API, `FieldDef` and `GridDef`                                                                          |
| `@kikstart/query-grid-react/ui`         | the same components, by the same names, bound to the provider                                                                                                                                                                   |
| `@kikstart/query-grid-react/edit`       | `EditableDataGrid` and `EditButton`; the editor, the keys and the edit bar load when Edit mode first turns on                                                                                                                   |
| `@kikstart/query-grid-react/styles.css` | layout and look for the package's own elements, on UI SDK's `--ui-*` tokens                                                                                                                                                     |
| `@kikstart/query-grid-postgres`         | `createGridHandler`, `validateGridDef`, the SQL builder and runner, the keyset cursor, `generateGridMigration`, `listMissingIndexes`                                                                                            |

Every symbol has one home: nothing is exported from two entry points.

## Install

```bash
npm install @kikstart/query-grid @kikstart/query-grid-react @kikstart/query-grid-postgres @ui-sdk/core@beta @ui-sdk/react@beta nuqs
```

React 19, UI SDK `0.1.0-beta.1` or later and [nuqs](https://nuqs.dev) 2.10 or later are peer dependencies of the React package. Every package ships ESM and type declarations; the React package is compiled with the React Compiler.

Import UI SDK's stylesheet once at the app entry, then the package's, in that order:

```ts
import "@ui-sdk/core/web.css";
import "@kikstart/query-grid-react/styles.css";
```

`web.css` gives every UI SDK component its look and defines the `--ui-*` tokens. The package does not import it for you: it belongs to the app, like any other UI SDK stylesheet, and sits in `@layer ui-sdk`. Put `@layer ui-sdk;` at the top of your global stylesheet so your own rules always win.

## Quick start

Write one def per grid: its fields (with a `cell` on any field that needs one), its indexes, its sort, the fields it aggregates by, its lane field and totals, and its storage. Each package reads its own slice of it, so the keys and types cannot drift. The library has no domain names of its own; a host passes its defs in.

```tsx
// orders-grid-def.tsx
import type { PostgresGridDef } from "@kikstart/query-grid-postgres";
import type { GridDef } from "@kikstart/query-grid-react/components";

export const ORDERS_GRID_DEF = {
  id: "orders",
  table: "orders",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  aggregateBy: ["status_code", "channel"],
  aggregateTable: "order_status_channel_counts",
  laneField: "status_code",
  totalFields: ["total", "item_count"],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    {
      key: "order_number",
      label: "Order",
      type: "integer",
      pinned: true,
    },
    {
      key: "created_at",
      label: "Created",
      type: "datetime",
    },
    {
      key: "status_code",
      label: "Status",
      type: "enum",
      options: STATUSES,
      cell: (value) => <StatusBadge value={value} />,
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
  searchFields: ["customer_name", "order_number"],
} satisfies GridDef & PostgresGridDef;
```

- The React package reads the fields, their cells, the sort, `aggregateBy`, `laneField` and the totals, and ignores `table` and `aggregateTable`.
- The Postgres package reads the fields, the indexes, `searchFields`, `aggregateBy`, `totalFields` and the storage, and ignores `cell`.
- **Aggregate by** keeps one row per distinct set of values of the named fields. Each row holds its row count and a sum for every total field, so a selection made only on those fields gets exact counts and totals at any size. Each field is non-null with fixed options, and the aggregate holds at most 10,000 rows (`AGGREGATE_ROWS_MAX`, the product of the option counts).
- **Totals** sum the named number fields over the selected rows. Each is also a sum column in the aggregate, so it is read exactly from the aggregate when the selection allows; otherwise it is summed live, only up to a cap.
- `laneField` is the board's lane field, one of the aggregated fields; a board move changes it.
- The in-memory source reads the fields and `searchFields`, and ignores indexes and storage.
- The types are layers, each with its own name: core's `BaseGridDef` and `BaseFieldDef`, the React package's `GridDef` and `FieldDef` (the base plus `cell`), the Postgres package's `PostgresGridDef` (the base plus `table`, `indexes` and `aggregateTable`). A `BaseGridDef` passes wherever a `GridDef` is expected.
- One object means the table and aggregate-table names are in the browser bundle, and the def file is a `.tsx` the server imports. A host that wants neither writes the layers as separate objects; the types allow both.

Generate the DDL from it: one `CREATE INDEX` per declared index, then the aggregate table and its triggers. `listTableMigrations` takes every grid def you have and returns one migration per table.

```ts
import { listTableMigrations } from "@kikstart/query-grid-postgres";

for (const migration of listTableMigrations([ORDERS_GRID_DEF])) {
  writeFileSync(
    `migrations/0002_query_grid_${migration.table}.sql`,
    migration.sql,
  );
}
```

Run its statements one at a time, outside a transaction (`psql -f` does; or send each of `migration.steps` on its own): the indexes are built `CONCURRENTLY`, and the aggregate steps open their own short transactions.

Serve it with one handler. The executor is yours; the handler validates the index before any SQL exists.

```ts
// app/api/orders/[[...route]]/route.ts
import {
  createGridHandler,
  type SqlExecutor,
} from "@kikstart/query-grid-postgres";

const execute: SqlExecutor = async (sql) =>
  (await pool.query(sql.text, sql.values)).rows;

const handle = createGridHandler({
  def: ORDERS_GRID_DEF,
  execute,
  basePath: "/api/orders",
});

export const GET = (request: Request) => handle(request);
export const POST = (request: Request) => handle(request);
```

`createGridHandler` takes a fetch-standard `Request` and returns a `Response`, so it runs under Next.js, Hono, Bun or a Worker. It answers the routes `createHttpSource` calls:

| Route              | Answers                                                                                                                                                                    | From                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `GET /`            | a keyset page: `{ rows, nextCursor, hasNext }`; `limit` sets the page size                                                                                                 | built in                                             |
| `GET /count`       | `{ count, capped, source }`; `exact=1` asks for the exact count                                                                                                            | built in                                             |
| `GET /total`       | one result per total field: `{ field, available, sum, rows, source }` or `{ field, available: false, code, params }`                                                       | built in                                             |
| `GET /facets`      | `[{ field, value, count, sums }]` from the aggregate table, one set per aggregated field, `sums` keyed by total field                                                      | built in                                             |
| `GET /export`      | the whole filtered result as CSV, streamed; `columns` names the fields (see "Export")                                                                                      | built in                                             |
| `GET /options`     | `[{ value, label }]` for a lookup field (`field`, `query`, `value`)                                                                                                        | the `options` hook                                   |
| `GET /transitions` | `[[from, to]]`, for the board                                                                                                                                              | the `moves.transitions` hook                         |
| `POST /lane`       | `{ id, to }` moves one row to another lane and returns it, for the board; `to` is checked against `laneField`                                                              | the `moves.change` hook                              |
| `POST /order`      | `{ id, after, before, lane? }` moves one row in a manual order, and with `lane` into that lane through `moves.change`, and returns the rows it changed (see "Row reorder") | a def with `reorderField`; `lane` also needs `moves` |
| `POST /edit`       | `{ edits: [{ id, field, value, expected }] }` writes every cell or none and answers `{ saved: true, rows }` or `{ saved: false, failures }` (see "Editing")                | the `edit` option                                    |

- A refusal is a 400, a refused transition or a `move_conflict` a 409, an omitted hook or an unknown route a 404, the wrong method a 405 and anything else a 500 that carries no detail.
- A `POST` body is read only as `application/json`, so a form posted from another site never reaches a hook.
- Every error body is `{ error, message, code, params }`. `code` and `params` are what the client renders through its messages; `message` is the code and its params as one log line. No English crosses the wire.
- `limit` is parsed: a value that is not a positive integer is a 400 `invalid_limit`, never `LIMIT NaN`, and a large one is capped at 1,000.
- Responses carry `cache-control: no-store` and `server-timing`.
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
  FacetPanel,
  FilterBar,
  FilterChips,
  FilterSidebar,
  TotalFooter,
} from "@kikstart/query-grid-react/ui";

export function Orders() {
  return (
    <OrdersQueryProvider>
      <CountDisplay />
      <FilterBar />
      <FilterSidebar />
      <FilterChips />
      <FacetPanel field="status_code" />
      <DataGrid />
      <TotalFooter />
    </OrdersQueryProvider>
  );
}
```

- `createHttpSource(def, basePath)` builds its capabilities from the def's own indexes and `aggregateBy`, so the host passes none.
- The bound `FacetPanel` takes `field`, the aggregated field it shows: a layout choice, like `fields` on `FilterBar`.
- The provider always takes a `source`. An HTTP source holds no rows, so it can sit at module scope, as above. A memory source holds its rows, so create it once per mount (`useState(() => createMemorySource(…))`).
- A def carries `cell` functions and a source is functions, so neither crosses from a server component to a client one: the provider module is the client boundary, and a server component composes the parts inside it.
- `def.id` names the grid: it keys the column state and the saved views the provider keeps in `localStorage`. Pass `columnPersistence` or `viewPersistence` to keep them elsewhere, or `NO_PERSISTENCE` to keep them nowhere.

The provider keeps the query in the URL through [nuqs](https://nuqs.dev), so mount a nuqs adapter once, above it: the one for your framework, or the plain React one where there is no router.

```tsx
// app/layout.tsx
import { NuqsAdapter } from "nuqs/adapters/next/app";

<NuqsAdapter>{children}</NuqsAdapter>;
```

- **The URL is the source of truth.** A control dispatches an action, `applyAction` checks that the capabilities answer the result, and the provider writes it through nuqs. Whatever nuqs then reports, the store follows.
- **Back steps through deliberate changes.** A filter, sort, view or reset pushes a history entry. Applying the search replaces the current one, throttled, so the terms tried on the way do not pile up.
- **Back, Forward and a `<Link>` to the same route flow back into the grid.** The provider decodes what nuqs reports with core's `decodeQuery`. A URL no index answers becomes the default query and is rewritten in place; a parameter the def does not own is left alone.
- **One URL format.** The parser map is built at runtime from the capabilities, on the keys core's `listQueryKeys` names for the fields the grid can filter (`f.<field>`, repeated per value; `r.<field>=min..max`; `q`; `sort`; `cursor`; `view`), and states go in and out through core's `encodeQuery` and `decodeQuery`. The server reads the same parameters with the same function.
- nuqs stays inside the provider: no hook of the package returns it, and the base components never see it. Column layout stays out of the URL.
- `StaticQueryGridProvider` leaves the URL alone and needs no adapter. It takes the same props plus a required `queryString`, starts from it and follows it when it changes.
- Two grids on one page each take a `urlPrefix`: `urlPrefix="a"` writes `a.f.status`, `a.q`, `a.sort` and `a.view`, so neither grid reads or overwrites the other's keys. Without a prefix they would share `q`, `sort`, `cursor` and `view`.

## Data source capabilities

The client parts read no table, no index and no aggregate table. What they need to know about the server is one small object:

```ts
interface DataSourceCapabilities {
  holdsAllRows: boolean;
  searchIsOrdered: boolean;
  narrowLimited: boolean;
  combineOr: boolean;
  canRun(query: QueryState): boolean;
  isNarrowed(query: QueryState): boolean;
  narrowBasis(query: QueryState): string;
  filterOps: Record<string, FilterOp[]>;
  groupFields: string[];
  subgroupFields: string[];
  sortFields: string[];
  thenByFields: string[];
  sortOrders: string[][];
  searchFields: string[];
  isFacetCountExact(query: QueryState, field: string): boolean;
}
```

- Core's `gridDefCapabilities(def)` builds it from the same indexes the server enforces, so the controls allow exactly what the handler accepts. `createHttpSource` calls it with the def, once per source. The index types and `getIndex` live in core for that reason: they describe what can be answered, and only what talks to Postgres lives in the Postgres package.
- `memoryCapabilities(def)` builds it for the in-memory source, where every field takes every operator of its kind.
- `holdsAllRows` and `searchIsOrdered` say how the source behaves instead of which kind it is: true for the in-memory source, false for an index-backed one.
- **What may be filtered comes from the data alone.** A field def says nothing about filtering. `filterOps` names, per field, the operators the source could ever answer: on a server grid every operator of the field's kind that some tier answers (a choice field's `any of` and `none of` only when an index names it), on a client grid every operator of the field's kind. `canRun` then says, query by query, which can be used now. An operator that cannot be used now stays in the menu, disabled, with its reason.
- **Every field gets one control**: an operator select and a value editor picked by the operator's shape (see "Operators"). `groupFields` is every field in an index's `filter` but a bare id. On a server grid many operators run over a narrowed set (see "The narrowed set"); `isNarrowed` says which query does, and `narrowLimited` that the source limits it at all.
- Everything in the client that used to read indexes reads this instead: the provider's URL guard, `applyAction`, `listAvailability`, the sort control, the search, the facet panel and the board.

## The two patterns

- **The SQL executor is a Strategy.** `SqlExecutor` is one function, `(sql, settings?, signal?) => Promise<rows>`. The runner decides what to run and under which statement budget, and hands every read the `signal` of its request, so an executor can cancel the statement of a request the client dropped (the demo's does: it starts each statement with a `/* qg:<uuid> */` marker and cancels through `pg_stat_activity` by that marker, never by a pid, so the cancel holds behind any transaction pooler, and its 5 s budget is a `SET LOCAL` in each statement's transaction); such a request is answered 499 and is not reported; the host decides how: `pg`, a serverless driver, a tenant router, a read replica. A value in `sql.values` is a string or, for several values of one field, an array of strings. The client's `DataSource` is the same pattern one layer up: `createHttpSource` and `createMemorySource` are two strategies behind the same parts.
- **The defs are models the engine reads.** Fields, indexes, the aggregated fields and the totals are plain data. The availability, the SQL, the DDL, the chips and the controls are all derived from them, so the design is metadata-driven and a host can build its defs from its own database or configuration at runtime. The library accepts a def as input and never imports one.

## Base components

`@kikstart/query-grid-react/components` holds the components with nothing under them: props in, callbacks out, no provider, no query state, no URL and no server. A control takes `disabled` and a `reason`; an option may carry them too.

```tsx
import { DataGrid, FacetPanel } from "@kikstart/query-grid-react/components";

<FacetPanel
  label="Kind"
  options={kinds}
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
| `FieldFilter`                                              | a `field`, its `ops` (each `{ op, disabled, reason, minLength }`), the `filter` and `onFilterChange`; `loadOptions` for a lookup                                                     |
| `EqualsSelect`                                             | a `field` with `options`, `values` (`null` is blank) and `onValuesChange`; `multiple`, `blank`                                                                                       |
| `LookupFilter`                                             | the same, plus a required `loadOptions`, and `valueLabels` and `onOptionPick` for the chosen values' labels                                                                          |
| `SortControl`, `SearchFilter`                              | options or a value, and one change callback                                                                                                                                          |
| `FilterChips`                                              | `chips`, `onRemove(chipId, valueId?)`, `onReset`                                                                                                                                     |
| `FacetPanel`                                               | `options` with counts, `values`, `onValuesChange`, `multiple`                                                                                                                        |
| `ViewSwitch`, `ColumnsMenu`, `CountDisplay`, `TotalFooter` | a value and, where it changes, a callback                                                                                                                                            |

- **`DataGrid` is a compound.** `<DataGrid />` is the default composition: `DataGrid.Root` holding a `DataGrid.Toolbar` with `DataGrid.Status` and `DataGrid.ColumnsMenu`, then `DataGrid.Selection` and `DataGrid.Body`. Compose the parts yourself to drop the toolbar, move the status under the grid or put your own controls beside it; the parts share the grid's handle through `DataGrid.Root`, and a part outside one throws. The select column is part of the body.
- **Column state** (order, width, visibility, pin) is internal to `DataGrid` by default and kept nowhere. Pass `columns` and `onColumnsChange` to control it, or a `columnPersistence` (`load` and `save`, sync or async; `createLocalStoragePersistence(key)` is one) to keep the internal state somewhere.
- **`FieldFilter` takes its operators as props**, each with whether it is available and, if not, why, so the base control knows no query or source. The list editors `EqualsSelect` and `LookupFilter` are exported on their own too. The bound `FieldFilter` in `./ui` reads the operators and their availability and dispatches `setFilter` and `removeFilter`.
- **A control's `reason` is its `title`.** Inside a `FilterSidebar` it is also shown as text: the sidebar sets `ReasonDisplayContext`, which a host's own container can set too.
- **`CardList` renders a field through its `cell`** when it has one, as the grid rows do: in the title, inside the badge and in the body. The card's own frame stays.
- **`CardList` fits more cards per row as the list widens**: one below 640px of its own width, two from 640, three from 1024 and four from 1440, never more than `maxColumns` (default 4). It virtualises rows of cards, so a wide list still renders only what is in view.
- **`StatusBoard`** moves a card at once and calls `onMove`. If `onMove` returns a promise that rejects, the board puts the card back. With `reorderable`, a card also moves within its lane, and `after` and `before` name its new neighbours there.
- **`./ui` holds one bound wrapper per base component, under the same name.** A wrapper reads the provider and renders the base component; none of the base component files imports a provider hook. The bound `DataGrid` has the same parts.
- **Which filters show is the layout's call, never the def's.** The bound `FilterBar` and `FilterSidebar` take `fields`, a list of field keys: the search, the default control for each of those fields in that order, then the sort. Without it they show every filterable field: the fields an index names on a server grid, every field on a client grid. One grid can show three filters in its bar and eight in its sidebar. `children` replaces the lot for a fully custom layout.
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
    errors: { too_broad: () => "Daardie soekterm is te breed." },
  }}
>
  <Orders />
</QueryGridMessagesProvider>;
```

- `useMessages()` merges the provider's messages over the defaults, so an override names only what it changes. Base components and bound wrappers read the same object; the query provider takes no messages.
- **Plurals** go through `Intl.PluralRules`, and lists through `Intl.ListFormat`. `selectPlural(locale, count, forms)` is exported for your own messages.
- **Core and the server speak codes, never English.** A refusal reason is `{ code, field, filters, range, sort }`; a `QueryRejected`, a failed request and an unavailable total are `{ code, params }`; a chip is data. The React package turns each into a sentence through `messages.reasons` and `messages.errors`. A host's own code, thrown from an `options` or `moves` hook as `new QueryRejected(error, code, params)`, renders through `messages.errors[code]`.
- **The locale is the app's.** `QueryGridMessagesProvider` takes `locale` (default `en`), and every count, sum, money value, date, plural and list a component renders is formatted in it, so the messages and the numbers cannot disagree. `useLocale()` reads it. A def carries no locale. A nested provider keeps the locale and the messages its outer provider set and it does not name, so an app can set the locale once and a page can add messages, or the reverse.
- **The currency is the host's, never the locale's.** `QueryGridMessagesProvider` takes `currency` beside `locale`, and a nested provider inherits it the same way; `useCurrency()` reads it. A money field's own `currency` wins over it, so two money fields of one grid can differ. With neither set, money is a plain number in the locale with two fraction digits and no symbol: nothing assumes `USD`. One field holds one currency.
- Only English ships.

The demo's [`/localized/af`](https://query-grid.vercel.app/localized/af) route is the in-memory grid in English, Afrikaans and Arabic. Each language is a full `QueryGridMessages` object, a locale and the host's own labels translated in its def; the Arabic page runs right to left and takes all six plural forms. Typing a message set as `QueryGridMessages`, not as overrides, makes the compiler name every key a translation lacks.

## Right to left

The components follow the page's direction. Nothing is configured.

- Pinned columns, the select column and virtual rows are placed with `inset-inline-start`; the stylesheet uses logical properties throughout.
- A column resize reads the direction when the gesture starts: in a right-to-left grid the handle sits on a header's left edge, dragging left widens the column, and the arrow keys swap.
- Column reorder, the roving focus and the drawer come from UI SDK and already mirror. `FilterSidebar` takes `side: "start" | "end"`.
- Every piece of text a component renders is isolated with `<bdi>`, so a left-to-right value inside a right-to-left grid keeps its own order.

The demo's [`/rtl`](https://query-grid.vercel.app/rtl) route is the orders grid under `dir="rtl"`.

## Several values per field

Filters are AND-combined unless Match any is on (see "The narrowed set"). Within one filter, `any of` takes several values.

- A list filter is `{ field, op: "any_of", values }`. In the URL its key repeats: `?f.status_code.any_of=paid&f.status_code.any_of=shipped`.
- The SQL is `t.status_code = ANY($1::text[])` with one array parameter; one value stays `= $1`. Nothing is concatenated.
- A list takes at most `maxValues` values, 20 unless the field says otherwise. Core validates it, `applyAction` refuses to pass it, and the server refuses it with `too_many_values` and the cap in `params`.
- Every index takes several values on its filter fields. No index opts out, and every list editor takes several values.
- A list editor is a UI SDK Select in `multiple` mode, or a Combobox with chips for a lookup field. `FilterChips` shows one chip per filter, listing its values, each with its own remove button.
- Several values of an aggregated field read the sum of their aggregate rows, for the count, the totals and the facet panel. The board shows one lane per selected value.
- The in-memory source matches any of the values.

## Operators

A filter is `{ field, op, … }`, and `op` is a key of one table, `OPERATORS` in core. Each operator has a value shape and the field kinds it applies to; a field's kind follows from its def (an array; a choice: options, a lookup, an enum, a boolean or an id; a date; a number; otherwise text). Nothing adds an operator list to a field def: what a field takes is `listFieldOps(field)`, and what the data answers now comes from the indexes.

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

| Shape     | Operators               | In the query                   | In the URL                                  |
| --------- | ----------------------- | ------------------------------ | ------------------------------------------- |
| one value | equals … less_or_equal  | `{ value }`                    | `f.total.greater_than=500`                  |
| a pair    | between, not_between    | `{ min, max }`                 | `f.total.between=100..900`                  |
| a list    | any_of, none_of, all_of | `{ values }`, `null` for blank | `f.owner.any_of=glen&f.owner.any_of=_empty` |
| a preset  | in_period               | `{ preset }`                   | `f.created_at.in_period=last-7-days`        |
| none      | blank, not_blank        | `{}`                           | `f.note.blank=`                             |

- **On a server grid** an operator is answered by an index, by an index of its own under the search budget, or over the narrowed set:

| Operator                                    | Index                                                           | Own index, budgeted                                   | Narrowed set                                     |
| ------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------ |
| `any_of`, `blank`, `not_blank`              | the field is in an index's `filter`                             | –                                                     | `blank`, `not_blank` on any other nullable field |
| `none_of` on a field with options           | after the browser rewrites it to `any_of` the rest              | –                                                     | –                                                |
| `none_of` on a lookup                       | –                                                               | –                                                     | always                                           |
| `equals` on a number or a date              | the field is in an index's `filter`, or is an index's `sort[0]` | –                                                     | otherwise                                        |
| `greater_than` … `between`                  | the first one on an index's `sort[0]`, a number or a date       | –                                                     | otherwise                                        |
| `not_equals`, `not_between`, `not_contains` | –                                                               | –                                                     | always                                           |
| `contains`, `starts_with`, `ends_with`      | –                                                               | a `{ text }` index on the field, 3 characters or more | otherwise                                        |
| `equals` on text                            | the field is in an index's `filter`                             | –                                                     | otherwise                                        |
| array `any_of`, `all_of`                    | –                                                               | an `{ array }` index on the field (`&&`, `@>`)        | otherwise                                        |
| array `none_of`, `blank`                    | –                                                               | –                                                     | always                                           |
| `in_period`                                 | as `between`, after the browser resolves it                     | –                                                     | –                                                |

- **Blank.** `blank` and `not_blank` exist on a field the def marks `nullable`, as `IS NULL` and `IS NOT NULL` (an array's `blank` also holds an empty one). `null` in an `any_of` list is "or blank": `?f.assignee.any_of=glen&f.assignee.any_of=_empty` for "Glen or nobody", as `(assignee = ANY($1) OR assignee IS NULL)`, a choice the list shows as `(blank)`.
- **None of.** On a field with a fixed list of values `none_of` is intent: the URL keeps it, `?f.status_code.none_of=cancelled`, and when the query runs it becomes `any_of` the remaining values (and blank, on a nullable field), so the server sees an ordinary `= ANY` and an option added later is included. It is not available when nothing would remain or the remaining list would pass `maxValues`. On a lookup `none_of` is `(col <> ALL($1) OR col IS NULL)` over the narrowed set.
- **Periods.** `in_period` names Today, Yesterday, Last 7 days, Last 30 days, This month, Last month or This year, resolved when the query runs to whole days in the viewer's time zone with both ends included. The labels are `messages.datePresets`.
- `none_of` on fixed values and `in_period` are intent the browser resolves. `toLiteralQuery(def, query, now)` turns both into literal filters, `withLiteralFilters` does it around a data source at fetch time, and both built-in sources are wrapped. The server never sees either and refuses both with `literal_required`; an operator the field's kind does not take is `invalid_op`.
- **A negation keeps a blank cell.** `not_equals`, `not_between`, `not_contains` and `none_of` match a row whose field is blank. A range is written as its two outer sides, `(col < $1 OR col > $2 OR col IS NULL)`, never as `NOT (…)`.
- **A day.** On a `datetime` field a day means the whole of it: `equals 2026-03-01` is that day's two ends, `greater_than` is past its last instant and `less_than` short of its first. A full instant compares exactly.
- **Text.** `contains`, `starts_with` and `ends_with` ignore case (`ILIKE`, with the value's `%` and `_` escaped); `equals` and `not_equals` compare the exact text, so `equals` on a field in an index's `filter` is `name = $1` on that index. A field may carry several filters: `?f.name.contains=invoice&f.name.not_contains=draft`.
- **One control per field.** The operator select lists what the source could ever answer for the field; one it cannot answer now is listed, disabled, with its reason, and a text operator answered only by a text index asks for three characters. The value editor follows the operator's shape: a list is the select or the lookup, one value a number input, a date picker or a text input, a pair two of them, a preset the period select, and `blank` nothing. Changing the operator keeps what it can of the value.
- **Chips** read as a sentence: `Total greater or equal R 500,00`, `Created between 2026-03-01 and 2026-03-31`, `Name starts with “inv”`, `Note blank`, `Status any of:` with a removable chip per value. The words are `messages.ops.<kind>.<op>` and `chipOne`, `chipPair`, `chipList`, `chipNone`.
- **A query holds up to 20 filters** (`FILTER_MAX`); the server refuses more with `too_many_filters`.
- **The in-memory source** runs every operator with no limit.

### Text and array indexes

Two kinds of filter have an index of their own, declared as members of `indexes`:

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

- **`{ text: "name" }`** is a trigram GIN index on one text column: `CREATE INDEX … USING gin (name gin_trgm_ops)`. A contains, a starts-with or an ends-with of three characters or more on such a field is answered at any table size. It keeps the order and the keyset paging of the grid, beside equality filters and a range on the sort, and it runs under the search's time budget: past `searchBudgetMs` the server answers `too_broad`.
- **`{ array: "tags" }`** is a GIN index on one array column: `CREATE INDEX … USING gin (tags)`. An `any of` (`&&`) or an `all of` (`@>`) on such a field runs the same way, under the same budget.
- **Without the index** the same filters are available over the narrowed set, like a range off the sort. So are a text value under three characters, `not_contains` and `not_equals`: no index answers those.
- **One narrowed part narrows them all.** A text filter with an index beside any narrowed part (a second range, a negation, a text filter without an index) joins the narrowed set, so the count that sizes the set is never a trigram scan.
- **They cost a write each.** A GIN index is written on every insert and on every update of its column. Declare one for the fields people filter by text, not for every text field.
- **Blank has no index kind of its own.** `blank` and `not_blank` on a field in an index's `filter` are answered by that index, beside its other filter fields, like `deleted_at` above; on any other nullable field they run over the narrowed set. A field a scope holds blank is usually one (see "Scopes"). There are no partial indexes.
- `validateGridDef` checks all three kinds, `generateGridMigration` writes them, and `listMissingIndexes` finds each in `pg_indexes` by its own shape. A partial index never counts.

On the demo's 620,000 orders a `customer_name` text filter returns its ordered first page in at most 17.2 ms and its capped count in at most 24.2 ms at p95, against the 120 ms budget, and a value nothing matches answers in under 1 ms. For a common value the planner walks the sort index and filters; for a rare one it reads the trigram index and sorts.

## Field types

| Type       | Holds                        | Kind                       | In a row         |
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

The kind picks the operators (see "Operators"). A field with `options` or a `lookup` is a choice whatever its type, except an array.

- `boolean`, `date`, `decimal` and `array` are new. In Postgres they are `boolean`, `date`, `numeric` and `text[]`.
- **A boolean** is a choice field with the two values `true` and `false`. Its control is a select worded by `messages.booleanTrue` and `messages.booleanFalse`, and its cell and chip read the same words.
- **A date** is a day everywhere: the URL, the SQL parameter (`$1::date`) and the row all hold `2026-03-01`. A period on a date field resolves to the viewer's calendar days. A `datetime` still compares instants, and its day-wide operators are that day's two ends.
- **An array** takes `any of` (`tags && $1::text[]`), `all of` (`tags @> $1::text[]`), `none of` and `blank`, never an equality. Its list editor is the select when the field has `options`, or the lookup when it does not; the in-memory source lists the values its rows hold.
- **A decimal crosses the wire as a number**, like an integer, so it is exact to 15 significant digits. That covers `numeric(10, 2)` and its kin; a column that needs more is not a `decimal` field.
- A row value is now `GridValue`: `string | number | boolean | string[] | null`. A `cell` takes that type.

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
- **It is ANDed into every read**: the page, the count, the totals, the groups and the narrowed size. `withScope(source, scope)` is the wrapper the provider applies; a host that builds its own stores calls it itself. It is built on `mapSourceQueries`, which lists every member of a data source that takes a query, so a wrapper of your own that rewrites queries cannot miss one.
- **It is never the user's.** The query, the URL, the chips and the active-filter count hold only what the user picked. A scoped field has no control, no URL key and is no group, so the page's address bar cannot widen the scope either. A request written by hand still can: see the last point.
- **It decides what runs.** The capabilities answer for the scoped query, so on a server grid a scope needs an index like any filter: the scope's fields sit in the `filter` of the indexes the grid uses.
- **Match any is withdrawn** while a scope is set. It would OR the scope with the user's filters.
- **Facet counts** follow the scope on a client grid. On a server grid they show while the scoped query is still an aggregate query, that is when the scope's fields are aggregated, and hide otherwise.
- **Lookup options are not scoped.** `fetchOptions` takes a field and a search text, never the query, so a lookup under a scope may list a value no row in the scope has.
- **A scope is read once**, like the def. A grid whose scope changes is another grid: give the provider a `key`, as above, and it starts again with the new scope and the same URL.
- A scope narrows what a user sees for convenience. It is not access control: the request still carries the filter, so the rows a user may not read are the handler's and the database's to refuse.

### Renamed in the operator model

| Before                                                                   | Now                                                                   |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `QueryState.equals`, `ranges`, `texts`, `overlaps`                       | `QueryState.filters`, a list of `{ field, op, … }`                    |
| `_empty`, `_not_empty`, `!value`                                         | `null` in an `any_of` list, `blank`, `not_blank`, `none_of`           |
| range flags `minExclusive`, `maxExclusive`, `exclude`, `preset`          | `greater_than`, `less_than`, `not_between`, `not_equals`, `in_period` |
| `TextOp`, `TEXT_OPS`, `RANGE_OPS`, `TEXT_FILTER_MAX`, `RANGE_FILTER_MAX` | `FilterOp`, `OPERATORS`, `FILTER_MAX` (20)                            |
| `setEquals` … `clearOverlap` (twelve actions)                            | `setFilter`, `removeFilter`, `removeFilterValue`                      |
| `equalsFields`, `rangeFields`, `textFields`, `overlapFields`             | `filterOps`                                                           |
| `Offers.equals`, `exclude`, `ranges`, `narrowRanges`, `texts`, …         | `Availability.filters`, per field and operator                        |
| `RangeFilter`, `TextFilter`, the `≠` toggle, the `texts` prop            | one `FieldFilter` per field                                           |
| index `{ equals, sort, then }`                                           | `{ filter, sort }`, two field lists; `then` is the rest of `sort`     |
| `range: true` on an index                                                | nothing: a number or date `sort[0]` answers ranges                    |
| `multi: false`, `Offers.multi`                                           | nothing: `any_of` always takes several values                         |
| `IndexDef.empty`, then `blank` (a partial index)                         | nothing: a field in an index's `filter` answers `blank`               |
| `textIndexes`, `arrayIndexes` on the def                                 | `{ text }` and `{ array }` members of `indexes`                       |
| `indexCapabilities(indexes, …)`, `isTextIndexed`, `isOverlapIndexed`     | `gridDefCapabilities(def)`; the planner functions take the def        |
| `planQuery(indexes, query, extras)`                                      | `planQuery(def, query, ordered?)`                                     |
| `OneFilter`, `PairFilter`, `PresetFilter`, `NoneFilter`                  | `ValueFilter`, `BetweenFilter`, `PeriodFilter`, `BlankFilter`         |
| `f.x=v`, `r.x=a..b`, `c.x=`, `o.x=` …                                    | `f.<field>.<op>=<value>`; the old keys are ignored                    |

### Renamed since 0.4.0

| 0.4.0                                                                        | Now                                                                                                             |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `QueryState.contains` (one filter or `null`)                                 | `QueryState.texts` (a list), and `QueryState.overlaps`                                                          |
| `setContains`, `clearContains`                                               | `setText`, `removeText`, `clearTexts`                                                                           |
| `capabilities.containsFields`, `Offers.contains`                             | `capabilities.textFields`, `Availability.filters`                                                               |
| `ContainsFilter`, the `contains` prop of the bar                             | `TextFilter`, the `texts` prop                                                                                  |
| `messages.contains*`, `messages.chipContains`                                | `messages.text*`, `messages.chipTexts`                                                                          |
| `CONTAINS_MAX_LENGTH`, `isContainsField`                                     | `TEXT_MAX_LENGTH`, `isTextField`                                                                                |
| a `cell` taking `string \| number \| null`                                   | a `cell` taking `GridValue`                                                                                     |
| `r.<field>` once per field                                                   | `r.<field>` repeats                                                                                             |
| `Cursor.sortValue` (one value)                                               | `Cursor.sortValues` (one per sort column)                                                                       |
| `Offers`, `OpOffer { offered }`, `listOffers`, `OfferContext`, `OfferTarget` | `Availability`, `OpAvailability { available }`, `listAvailability`, `AvailabilityContext`, `AvailabilityTarget` |
| `createOfferStore`, `OfferStore`, `initialOfferContext`                      | `createAvailabilityStore`, `AvailabilityStore`, `initialAvailabilityContext`                                    |
| `useOffers`, `useOfferState`, `useOfferContext`, `OfferState`                | `useAvailability`, `useAvailabilityState`, `useAvailabilityContext`, `AvailabilityState`                        |
| `useReorderOffer`, `ReorderOffer`, reorder mode `"held"`                     | `useReorderAvailability`, `ReorderAvailability`, reorder mode `"unavailable"`                                   |
| the `qg-header-sort-held` class                                              | `qg-header-sort-unavailable`                                                                                    |
| `listCapableOps`                                                             | `listAllowedOps`                                                                                                |

Added since 0.4.0, for an application that builds these objects itself: a `DataSource` also has `fetchExport` and `reorderRow`, `DataSourceCapabilities` also has `thenByFields` and `sortOrders`, `Availability` has `thenBy`, a sort chip has `then`, and `GridLimits` has `exportLimit`. `QueryState.thenBy` is optional, so a query written for 0.4.0 still type-checks. A page's `ORDER BY` and cursor are unchanged for a single sort.

A URL written before the operator model is ignored and the grid opens on its default query.

## Limits

Seven numbers bound what the server does. They are `GridLimits` in core, with `DEFAULT_LIMITS`:

| Limit            | Default | Bounds                                                                       |
| ---------------- | ------- | ---------------------------------------------------------------------------- |
| `pageLimit`      | 200     | the page size when a request names none (a request is still capped at 1,000) |
| `countCap`       | 10,000  | the capped count and the live total                                          |
| `searchLimit`    | 500     | the rows a search returns, and its count and total                           |
| `searchBudgetMs` | 120     | the statement budget of a search, and of a filter with a text or array index |
| `narrowLimit`    | 100,000 | the rows the indexed filters may leave for an expensive operation            |
| `exportLimit`    | 50,000  | the rows one export may send                                                 |
| `editLimit`      | 500     | the cells one save may write                                                 |

```ts
const handle = createGridHandler({
  def: ORDERS_GRID_DEF,
  execute,
  limits: { countCap: 50_000, narrowLimit: 250_000 },
});
```

- Passing nothing keeps every default. `resolveLimits` refuses a value that is no positive integer when the handler is made; `exportLimit` alone may be 0, which turns export off. Each runner function takes the limits as its last argument.
- They are set once, on the server. The browser holds no copy: a capped count says it is capped, a refused total carries the cap, the narrowed size carries its limit, and `GET /limits` (`source.fetchLimits`, `useLimitsState()`) answers all seven, with the editable fields when the handler has the `edit` option.
- `PAGE_LIMIT_MAX` (1,000), the search length (3 to 80 characters) and the identifier length stay fixed.

## The narrowed set

Some operations have no index to answer them at any size: an OR across fields, a range the index does not bound, a second range on a field, a negation (`not_equals`, `not_between`, `not_contains`, `none_of` on a lookup), a text or array filter on a field with no index of its own, and `blank` on a field no index holds. They are allowed over a **narrowed set**: the rows the indexed filters leave, when those number at most `narrowLimit`.

- **Match all / Match any.** A toggle on the filter bar. Match any ORs the filters. Each one is counted through its own index and the counts are summed; the sum is the set.
- **Ranges on any date or number field.** A range on a number or date field that is an index's `sort[0]` is still answered by that index while the grid sorts by it. Any other range, and a second one, is a filter over the narrowed rows.
- **Text filters.** `?f.note.contains=gift` is `note ILIKE '%gift%'` over the narrowed rows; a field with a `{ text }` index skips the narrowed set (see "Text and array indexes").
- **Negations, blanks and arrays.** `not_between`, `not_equals`, `not_contains` and `none_of` on a lookup are always filters over the narrowed rows. So are `blank` and `not_blank` on a field no index holds, and an array filter on a field with no index.
- **The size** comes from the count the grid already has: the indexed filters counted up to the limit, or read exactly from the aggregate table for an aggregate query. A small table qualifies with no filter at all. `GET /narrowed` answers it and the availability read it.
- **Over the limit** the controls stay visible and are unavailable, with the reason: `Narrow by Status or Customer account first: 620 000 rows.` in the control's `title`, and as text in the sidebar.
- **The server checks again.** Before a narrowed query runs it counts the core itself and refuses past the limit with `narrow_first`, so a typed URL cannot run one. The statement then runs with `enable_seqscan = off`; the executor's statement timeout stays the safety net.
- **The in-memory source** takes all of them with no limit.

`planQuery(def, query)` is the split: the core an index answers, whether anything runs over its rows (`narrowed`), and whether the core holds a filter with an index of its own (`budgeted`). With `ordered` set it ignores the text and array indexes, so a size is always counted through a btree. A query already over a narrowed set may change its filters; if that widens the set past the limit, the grid shows the refusal and the way back.

## Grouping

`?group=status_code` groups the grid by one field; `?group=status_code,channel` nests a second level under it.

- **By an aggregated field** the headers are the aggregate table: each value's count and every total, in one read, at any table size. With a filter the aggregate cannot hold they fall back to one capped live count per value, like the grid's own count, and carry no sums.
- **By any other filter field** the headers are one live `GROUP BY` over the narrowed rows, so the option is unavailable until the indexed filters leave at most `narrowLimit` rows. A lookup field's label is read in the same statement; an empty value is its own group; past 200 groups the list is cut and says so.
- **Rows** load per group. Opening a group starts a keyset row store for the query with that value added, the same row store a board lane uses; a collapsed group loads nothing, and each open group has its own Load more.
- `DataGrid` takes `groups`, and renders header rows, the rows of open groups and a load-more row in the one virtual list. The bound `DataGrid` builds them from `createGroupStore`. `GroupControl` is the select that sets the field, in the default filter bar after the sort.
- **Two levels** nest only two aggregated fields, and only under an aggregate query: filters on aggregated fields alone, no search, no Match any. Both levels are then one `GROUP BY status_code, channel` read of the aggregate table, so every pair's count and sums are exact at any size and each parent is the sum of its children. A second level on any other field is not available, and under any other filter the Then select is unavailable with its reason; adding such a filter drops the second level and keeps the first. A third level is refused.
- **Nested rows.** A parent header is indented one step less than its children and toggles them without reading anything. Each open leaf has its own keyset row store and its own Load more; closing a parent keeps its leaves' rows.
- `GroupControl` gets a Then select beside the group select once a group is chosen; it sets `group[1]` with `setSubgroup` (`null` clears it), and the chips show one group chip per level.
- **Averages.** A group header shows each total's sum and its average, the sum over the group's count.
- The count and the totals in the page header stay the query's own.

On 620,000 orders the two-level headers, status then channel, are one read of the aggregate table: 0.21 ms at the median and 0.23 ms at p95, the same as one level (0.18 / 0.19 ms).

## Sorting by several columns

A sort is one list of up to three columns (`SORT_MAX` is 3): `QueryState.sort` is `[{ field, direction }, …]`, first column first. The def's `defaultSort` is the same list, so a grid can start sorted by status, then due date. The URL holds every column (`?sort=item_count.desc,total.desc`) and leaves the sort out when it is the default order.

```ts
indexes: [
  { filter: [], sort: ["created_at"] },
  { filter: [], sort: ["item_count", "total"] },
],
```

- **An index declares a composite order** with more than one `sort` column. It is one btree over the filter columns, the sort columns and the key, and it answers that order at any table size, both ways: a page is `(item_count, total, id) < ($1, $2, $3)`, one row comparison over the whole sort key.
- **One direction for every column.** One index read forward or backward gives every column the same direction, so `item_count desc, total desc` and `asc, asc` are the index's and `desc, asc` is not.
- **Any other further column runs over the narrowed set**: a column no index orders, or one that runs the other way. The first column still needs its index. The page reads the rows the indexed filters leave, at most `narrowLimit`, and sorts them; its keyset is spelled out column by column behind a bound on the first, so a deep page still starts at the cursor.
- **A further column must have a value in every row** on a server grid: a nullable or an array field is never one, and neither is the key.
- **A client grid** sorts by any fields, each its own way, with no limit.
- **The key breaks ties the first column's way**, in Postgres and in memory, so the two page identically.
- **A column only a composite index sorts brings the rest of its order.** Clicking Items on the demo sorts by Items, then Total: `capabilities.sortOrders` lists the declared orders and `setSort` reaches them.
- **Headers show the order.** A sorted header carries its direction and, with more than one, its place (1, 2, 3). Click sorts by that column alone. Shift+click adds it as the next column, turns it, then removes it. A column the data cannot sort by now is a disabled button with the reason as its `title`; a column that can never sort is a plain label.
- **The sort control** in the filter bar has a Then by select beside it, with a direction button per chosen column. The sort chip reads `Sort: Items ↓, then Total ↓`.
- **A default order of several columns** starts the grid, comes back from Reset, the sort chip's clear (`resetSort`) and every fallback, and on a server grid must run one way and be an index with no filter on exactly those columns, or `validateGridDef` refuses it.
- Actions: `setSort` replaces the sort, `addSort` adds or turns a column, `removeSort` drops one, `resetSort` returns to the default order. `Availability.thenBy` lists the columns that may be added now, and `capabilities.thenByFields` the ones that ever can.

On 620,000 orders a page of the composite order, first or 200,000 rows deep, takes 1.0 ms at the median and 1.2 ms at p95, read from `auto_orders_item_count__total` with no Sort. A second column the other way over a 100,000-row narrowed set is 1.0 / 1.1 ms for the first page and 1.2 / 1.4 ms for a keyset page at its far end.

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

- **Bounded by `exportLimit`**, 50,000 rows by default, set on the server. Before the first page is read the result is counted up to the limit (from the aggregate table when it can be), and an export over it is a 400 `export_too_large` with the limit in `params`. A search exports what it returns and is refused past `searchLimit`.
- **Streamed in keyset pages** of 1,000 by `walkExportPages`, the page walker with that count in front. Nothing is buffered on the server, and a deep page costs what the first does. The narrowed set is sized once for the walk.
- **The columns** are the `columns` parameter, field keys in order; the bound `ExportButton` sends the visible columns in their current order. Without it every field that is not hidden is sent. An unknown column is a 400.
- **The cells** are plain values: money in major units (`1234.56`), a date as stored, an option as its label, a list joined with commas. The header row is the field labels. The file is UTF-8 with a byte order mark and CRLF line ends. Every text cell is quoted and a number is not.
- **Formula cells are neutralised.** A text cell that starts with `=`, `+`, `-`, `@` (after any spaces, and in their full-width forms), a tab or a carriage return is led by an apostrophe, so a spreadsheet shows it and never runs it. Quoting every text cell means no list separator of any locale can split one into a cell that starts that way. A number the encoder formatted itself keeps its sign; an option label is text, whatever its field's type.
- **It can be turned off.** `limits: { exportLimit: 0 }` makes `/export` a 404. An export is the one read that costs what it sends: at the default limit it is one count and up to 50 page reads on one request, and over a narrowed set each of those pages reads the set again. A host that serves the handler in public sets the limit to what it will pay for, or to zero.
- **The button** is disabled with its reason when the count is known to be over the limit, shows a refusal beside it, and downloads `<def.id>.csv`. `useQueryGridActions().fetchExport(columns?)` returns the same text for a host's own button.
- **A client grid exports from memory**, with no limit.
- **A scope is honoured**: `fetchExport` is one of the reads `mapSourceQueries` wraps.
- **Another format is the host's.** Core has no dependencies, so there is no Excel or PDF here. On the server, `walkExportPages(def, execute, query, signal, limits)` yields the same bounded pages of rows for a route with its own encoder; in the browser, `encodeCsv`, `formatExportValue` and `listExportFields` are the pieces the CSV is made of.

On 620,000 orders an export at the limit is one count of 12.5 ms (13.5 ms at p95) and fifty pages of 1,000 rows at about 3.5 ms each (5.5 ms at p95), first page or last.

## Selection and bulk actions

The grid selects rows. A host reads the selection and puts its bulk actions in the selection bar.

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

- `useRowSelection()` is `{ kind: "none" }`, `{ kind: "rows", ids }` or `{ kind: "matching", query, scope, count, capped }`.
- **Everything matching is the query, never ids.** When every loaded row is selected and more match, the bar shows `Select all 620 000 rows that match`. The selection is then the query and the scope, for the host to run its action over on the server with the same filters.
- **No extra query.** The count shown is the one the page already has, read from the count store only while a selection is up. Selecting sends nothing.
- Deselecting one row of an everything-matching selection leaves the loaded rows by id. A new query clears the selection. `clearSelection()` clears it from the host.
- The base `DataGrid` takes `onSelectionChange({ ids, allMatching })`, `matchingCount` (the text of that button) and `selectionKey` (a change clears the selection). `DataGrid.Selection` is the bar, hidden while nothing is selected, and its children are the host's actions.
- **The card list and the board select too.** Each card has a check; Shift extends a selection, and Space on a card in the list toggles it. They take the same `onSelectionChange`, `matchingCount` and `selectionKey`, and their bar holds `selectionActions`. The bound `CardList` and `StatusBoard` write the provider's one selection, so `useRowSelection()` and a host's bulk action work the same in all three views; switching views clears it. On the board, everything matching is the grid's query across every lane.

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

- **Open.** The open target is the first visible column the grid renders itself (a field with a `cell` of its own is the host's, and is skipped): a link with `rowHref` (so a middle click and a new tab work), a button with `onRowOpen` alone. With both, a plain click calls `onRowOpen` and anything else follows the link. Enter on any cell of the row opens it. A `rowHref` that is no web or same-site address is not rendered as a link.
- **Actions.** `rowActions(row)` returns UI SDK `MenuItem`s. The grid adds one trailing column, sticky at the inline end, with a trigger per row and one UI SDK Menu for the whole grid, so the menu's keyboard, typeahead, dismissal and focus return are UI SDK's. Shift+F10 or the menu key on a cell opens that row's menu, and a right click anywhere on a row opens it at the pointer. Without `rowActions` a right click keeps the browser's own menu. `onRowAction(value, row)` runs the chosen item; a returned promise keeps the item pending.
- The triggers are named for their row (`Actions for 566601`) through `rowLabel`, which defaults to the first visible column. One trigger is in the tab order, on the row that holds the grid's tab stop, and the same goes for the reorder handles.
- A link or a button inside a cell keeps its own click: a press on one does not start a cell range.
- **The card list and the board** take the same `rowHref`, `onRowOpen`, `rowActions`, `onRowAction` and `rowLabel`. The card's title is the open target and each card has an actions trigger, with one Menu per view. The cards are one tab stop: the arrows move between them, Enter opens the focused card, and Shift+F10 or the menu key opens its actions. On the board Space still lifts a card to move it, and a press on a card's check, title or actions button never starts a drag.
- The package ships no row form and no delete dialog: the callbacks are the seam. Cells edit in place (see "Editing").

## Row reorder

Drag any row by its handle to put it in your own order, filtered or not, on a list of any size, and the order is saved. The keyboard works too: Space on the handle picks the row up, the arrows move it, Home and End send it to an end, Space drops it and Escape puts it back.

```ts
export const STAGES_GRID_DEF = {
  id: "stages",
  reorderField: "position",
  defaultSort: { field: "position", direction: "asc" },
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "name", label: "Name", type: "text" },
  ],
} satisfies GridDef;
```

- **`reorderField`** names a hidden decimal column. It is no field: never shown, filtered or exported, and nothing is added to `fields`. A def without it has no reorder at all.
- **Manual order is the sort `reorderField` ascending**, labelled "Manual order" in the sort menu and the chip. Every other sort ignores the column.
- **The handle has three modes.** Ready (manual order) drags. Under any other sort it looks enabled and reads "Switch to manual order": pressing it switches the sort, keeps that row in view and puts focus on its handle. Unavailable (grouped, or a source that cannot sort by the column) is disabled with the reason; under a group the column is gone.
- **One row is written per move, at any size.** The moved row takes the value halfway between its new neighbours in the whole table (`placeBetween` in core), rounded to 15 significant digits so the float8 a page reads prints back to the value stored and a keyset cursor lands on its row. A move between two loaded rows of a paged or filtered list is valid: the row goes right after its upper neighbour in the whole table, and a top drop goes right before its lower one. When no value fits between two rows the gap has run out: Postgres spreads the few rows packed in that gap, the in-memory source numbers the whole list again.
- **Postgres** needs one `numeric` column and one index `(column, id)`, which the def implies: `generateGridMigration` writes `ADD COLUMN IF NOT EXISTS`, refuses a column of another type by name, numbers rows that have no value after the last one, builds the index `CONCURRENTLY`, and holds the column `NOT NULL` through a check validated without a blocking scan. A new row brings its value: the largest plus one. `createGridHandler` answers `POST /order` itself, with one statement: it locks the neighbour row, reads the next row from the index and writes the moved row, and returns the rows it changed.
- **In memory**, rows with no value are numbered after the last one on load, in key order.
- The grid moves the row at once. Moves are saved one after another, a save that fails reloads the rows and says so, and no page loads during a drag.
- The base `DataGrid` takes `onRowReorder(move)`, `reorder: { mode, reason, error }` and `onReorderSwitch(row)`. `useReorderAvailability()` gives the bound grid's mode and the sentence for an unavailable one.

### Manual order in board lanes

With a `laneField` and a `reorderField`, the board's lanes are in manual order, whatever the grid's sort, like cards on a Trello board. Drag a card up or down its lane, or press Space, the arrows and Space, and the order is saved; a card dropped into another lane takes the place it was dropped at.

- **The def implies the index `{ filter: [laneField], sort: [reorderField] }`** (`listGridIndexes`), beside the plain reorder index, so each lane is one index walk and a move one write at any size. When the lane queries cannot run in manual order (another filter no index combines with it), the lanes fall back to the default sort and a card moves between lanes only.
- **A move within a lane** is the grid's `RowMove` to `POST /order`. The order is one column across the table, and the new value sits halfway between the card and its neighbour in the whole table, never past its neighbour in the lane, so it lands in the right place in the lane.
- **A move into another lane** is `POST /order` with `lane`. The handler calls `moves.change` first, so every lane change runs the application's own checks and side effects (an authorization, an audit row, an `updated_at`) however the card was moved, and the hook's refusal is the answer. Then the same one-row statement as a move within a lane writes the place. If that write fails, the card stays in its new lane at its old order value, which is a valid place. A move into an empty lane has no neighbour, so it is `POST /lane` alone. Without `moves` a lane is a 404.
- **`move_conflict`.** A move whose row or neighbour is gone is one 409 `move_conflict` with no params, so the answer says nothing of which rows exist. The client never allows a move the transitions forbid, so this only means what the user saw was out of date: the grid reloads its rows, the board reloads both lanes, and both say the rows changed.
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
- **Bounded.** A save holds at most `editLimit` cells, 500 by default. It touches that many rows by primary key, so its time does not grow with the table, and it adds no index. Aggregate tables kept by triggers stay exact, because the write is an ordinary `UPDATE`.
- **Edit mode** is in the URL as `edit=1`, only on the grid view, and never in a saved view. Grouping and manual order are unavailable while it is on.
- **Querying comes first.** While drafts exist the rows, count, totals and facets hold still, and a query change, Back or a link out asks before it drops them.
- **Measured.** `bun run --filter demo lag` types and tabs across rows on the production build, at normal speed and at 4x CPU slowdown, and writes [`apps/demo/lag/lag-report.md`](apps/demo/lag/lag-report.md).

## Saved views

A saved view is a name, the grid's query string (filters, Match, group, search, sort and the `view` key) and its column state (order, width, visibility, pin). The bound `SavedViews` saves the current state under a name, lists the grid's views, applies, renames and deletes them, and marks the applied one **Modified** once any of those parts differs from it, with **Save over** to keep the change.

```tsx
import { SavedViews } from "@kikstart/query-grid-react/ui";

<SavedViews />;
```

- **One grid, many views.** Views are kept per `def.id`, and a name is unique within a grid, ignoring case and outer spaces. A taken or blank name is refused with `view_name_taken` or `view_name_blank`, shown from `messages.viewNameProblems`.
- **The application owns the storage.** The provider keeps views through a `ViewPersistence` (`load` and `save(views)`, sync or async), like `ColumnPersistence`. The default is `localStorage` under `query-grid:<id>:views`; pass `viewPersistence` to keep them in a database, or `NO_PERSISTENCE` to keep them for the session only. What `load` returns goes through core's `normalizeSavedViews`, so a stored list from an older version cannot break the grid.
- **Applying is an ordinary change.** `applyView` decodes the stored query string with the same codec as the URL and replaces the query store with a push, so Back returns to the state before it. A view no index answers falls back like a URL nobody answers, and then shows as Modified.
- **The applied view is session state.** It is not in the URL. On load the first saved view equal to the current state counts as applied.
- Core holds the model (`addSavedView`, `renameSavedView`, `removeSavedView`, `overwriteSavedView`, `validateViewName`, `isViewModified`, `getMatchingView`, `normalizeSavedViews`); `useSavedViews()` and the actions `saveView`, `applyView`, `renameView`, `deleteView` and `saveOverView` serve a control of your own. The base `SavedViews` in `./components` takes `views`, `appliedId`, `modified` and the callbacks.

## Row numbers

`rowNumbers` on `DataGrid` adds a "#" column that numbers the rows 1, 2, 3 in the current view, under any sort and filter, counting on as keyset pages load. It is a layout choice, not the def: computed in the browser, never stored, sorted, filtered or exported. In manual order it is each row's place and follows a drag at once.

## Cells

A field renders through its `cell` when it has one. Without one, `render` picks a ready-made cell:

| `render`  | Shows                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| (none)    | the value formatted by its type: text, date, date and time, money, Yes / No                                |
| `"badge"` | the value's label in a badge, toned by `tones[value]`: `neutral`, `info`, `success`, `warning` or `danger` |
| `"list"`  | an array as the first three items and `+2` for the rest                                                    |

- `BadgeCell`, `ListCell`, `LinkCell` and `FieldCell` are exported from `./components` for a custom `cell`, and `createLinkCell((value, row) => href)` makes a link cell. Only a web, mail, phone or same-site address becomes a link; anything else is shown as text.
- `render` and `tones` are plain data on the field, so a stored def can carry them.
- The badge tones are tints of `--ui-primary` and `--ui-destructive`; restyle `.qg-badge[data-tone]` for a palette of your own.
- The row link, the reorder handle and the actions menu are the grid's own columns, not renderers.

## Stored grid defs

A def kept as JSON in a database is untrusted input. `normalizeStoredGridDef(input)` returns `{ ok: true, def }`, a fresh def holding only known keys, or `{ ok: false, problems }`, a list of codes with a `path`:

```ts
import { normalizeStoredGridDef } from "@kikstart/query-grid";

const result = normalizeStoredGridDef(JSON.parse(stored));
if (!result.ok) {
  throw new Error(result.problems.map((item) => item.code).join(", "));
}
const def = { ...result.def, table: "orders" } satisfies PostgresGridDef;
```

- It accepts the core def and its indexes: `id`, `fields`, `defaultSort`, `aggregateBy`, `laneField`, `totalFields`, `searchFields`, `reorderField`, `key` and `indexes`, each `{ filter, sort }`, `{ text }` or `{ array }`.
- **It checks the shape, not the truth.** A stored def can name any column and claim any index. Pass `{ fields: [...] }` to hold it to the columns it may show, so a stored def cannot reach one the host never meant to expose, and run `listMissingIndexes` against the database before serving it: an index the def declares and the table lacks is a sort over the whole table.
- An unknown key is `stored_unknown_key`, a wrong shape `stored_invalid`, a reference to a field the def lacks `stored_unknown_field`, a repeat `stored_duplicate` and an oversized list `stored_too_many`. It never throws and reports up to 50 problems.
- **Storage is the host's.** `table` and `aggregateTable` are refused, so stored JSON never names a table; the host adds them and runs `validateGridDef` for the Postgres rules.
- A field key is a plain identifier and never `__proto__`, `constructor` or `prototype`.
- A `cell` is a function, so it is never stored: `render` and `tones` are the stored form.
- Which filters, columns and actions a screen shows stays the layout's: props on the parts, never keys of a def.

## Styling

Two stylesheets, one set of tokens.

- **`@ui-sdk/core/web.css`** styles every UI SDK component the package renders: Select, Combobox, Date Picker and its calendar, Number Input, Input, Popover, Drawer, Checkbox, Segmented Control and Button. It reads about 36 `--ui-*` custom properties: background, foreground, muted, border, input, primary, destructive, ring, radius, spacing, font size and fonts.
- **`@kikstart/query-grid-react/styles.css`** covers only what `web.css` does not: the grid, its rows, cells, header and resize handle, the card list, the board, the chips, the facets, the count and total, and the layout of the filter bar and sidebar. It defines no tokens of its own; it reads the same `--ui-*` properties. The look of UI SDK components is left to `web.css`: the only rules that touch them size the controls inside the filter bar and flatten the buttons the package uses as facets, header sorts, pins and chip removers. Every selector sits inside `:where()`, so it has no specificity and any rule of yours wins.
- Layout the grid cannot work without (sticky and absolute positioning, widths, flex) is inline.
- **The narrow layout is opt-in.** Give a wrapper around the parts `container: qg-layout / inline-size`. When that container is under 40rem, the chips and the facet panel each become one row that scrolls sideways, the grid toolbar puts its status on a row of its own, and the board's columns snap one at a time. The filter drawer fills the screen under a 40rem viewport with no opt-in. Which filters stay on the bar at that size is the host's layout: the demo keeps search and sort and leaves the rest to the drawer.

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

The package has no theme of its own: it follows the host's `--ui-*` tokens, so it is dark wherever they are. `web.css` already gives every token a light and a dark value with `light-dark()` and `color-scheme: light dark`, so with no tokens of your own it follows the system. A host with its own palette writes its tokens the same way and sets `color-scheme` to pick the theme; a light-only app sets `color-scheme: light` on `:root`. The grid also uses `--ui-primary` as a text colour, for a sorted header and an active pin, so pick a primary that reads at 4.5:1 on `--ui-background` in each theme as well as under `--ui-primary-foreground`.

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
| `useAvailability`, `useAvailabilityContext`       | which filters, ranges, sorts and search are answered now, and which take several values                                                                              |
| `useAvailabilityState`                            | whether one control is available, and the sentence that says why not                                                                                                 |
| `useRowsState`                                    | the loaded rows, paging status and whether the result was capped                                                                                                     |
| `useCountState`, `useTotalState`, `useFacetState` | count, total and facet counts, each fetched only once something reads it                                                                                             |
| `useFilterChips`                                  | one entry per active filter and the sort: the chip as data, and its labelled item                                                                                    |
| `useColumns`                                      | column order, widths, visibility and pinning, and the laid-out columns                                                                                               |
| `useGridView`                                     | the current view                                                                                                                                                     |
| `useRowSelection`                                 | the selected row ids, or everything matching as the query and scope with its count                                                                                   |
| `useReorderAvailability`                          | the reorder mode (ready, switch or unavailable) and, when unavailable, the sentence that says why                                                                    |
| `useQueryGridActions`                             | every change: `dispatch`, `loadMore`, `requestExact`, `setView`, `rememberLabel`, `loadOptions`, `moveRow`, `fetchExport`, `clearSelection`, `reorderRow`, `setEdit` |

The hooks read; `useQueryGridActions()` changes. The stores behind them are not part of the public surface.

Without React at all, core is the whole model: `createQueryStore`, `createRowStore`, `createCountStore`, `createAvailabilityStore`, `listAvailability` and `applyAction` are plain functions over an emitter. `createAvailabilityStore(query, rows, source)` derives the context availability is read against from the rows and the narrowed size, `start()` begins following them, and `query.dispatch(action, availability.getState())` applies an action against it. `explainUnavailable(query, target, context)` returns the reason a control is unavailable as a code and the fields that block it. For the application's own export, `useQueryState()` is the query, `useColumns().layout` the visible columns in order, and `walkExportPages(def, execute, query)` on the server yields every page of the result by keyset, refused first when it is over `exportLimit` (`walkGridPages` is the same walk with no limit).

## The in-memory data source

`createMemorySource(def, rows, options?)` from `@kikstart/query-grid/memory` runs the same parts and hooks over rows already loaded in full. It filters, sorts, counts and totals in JavaScript. Indexes do not apply: every field is a filter and a sort, available in any combination, with several values per field, and the facet counts follow every other filter. The def's `searchFields` lists the fields the search looks in; without it there is no search, and on a server grid it is also the columns of the trigram index. The source reports every move between lanes as allowed; a host that restricts them passes `transitions` to `StatusBoard`.

```tsx
import { createMemorySource } from "@kikstart/query-grid/memory";

const source = createMemorySource(TASKS_GRID_DEF, rows);

<QueryGridProvider def={TASKS_GRID_DEF} source={source}>
```

A source carries its own capabilities. Create it once per mount, because it holds its rows. It is meant for small lists: up to a few thousand rows. Every change filters and sorts the whole array, which is instant at 400 rows (the demo's [`/memory`](https://query-grid.vercel.app/memory) route) and still under a frame at 5,000. Past that, give the table indexes and an index.

## Design as built

### Field defs and indexes

One field description drives the grid and the filters. Core's `BaseFieldDef` carries `key`, `label`, `type`, `options`, a `lookup` for large option lists, `maxValues`, `nullable`, a `currency` on a money field, `grouping: false` on an integer that names a row rather than counts, and layout hints (`width`, `pinned`, `hidden`, `wrap`). The React package's `FieldDef` extends it with `cell`; the Postgres package never reads it. A core `BaseGridDef` is an `id`, the fields, the default order (`defaultSort`, a list of one to three sort columns), the fields it aggregates by, the lane field, the total fields and `key`, the field that names a row (`id` when left out); `readRowKey(def, row)` reads it. On a Postgres grid the key field's name is its column. A host writes one object per grid that satisfies the layers it uses. A field says nothing about filtering: the indexes do, on a server grid, and on a client grid every field is a filter.

The def then declares its **indexes**. An index is the unit the data layer answers, because a filter plus a sort is fast only when one index serves both:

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

- a sort index answers `any_of`, `equals`, `blank` and `not_blank` on its `filter` fields, its order, and a range on `sort[0]` when that is a number or a date
- a text index answers `contains`, `starts_with` and `ends_with`, and an array index `any_of` and `all_of`, under the search budget
- the def's `searchFields` is a list of columns matched by substring

The demo's orders grid declares eleven sort indexes, one text index and the search:

| Index                                           | Columns                                        |
| ----------------------------------------------- | ---------------------------------------------- |
| no filter, sort `created_at`                    | `(created_at, id)`                             |
| no filter, sort `total`                         | `(total, id)`                                  |
| `status_code =`, sort `created_at`              | `(status_code, created_at, id)`                |
| `status_code =`, sort `total`                   | `(status_code, total, id)`                     |
| `customer_id =`, sort `created_at`              | `(customer_id, created_at, id)`                |
| `region =`, sort `created_at`                   | `(region, created_at, id)`                     |
| `channel =`, sort `created_at`                  | `(channel, created_at, id)`                    |
| `assignee =`, sort `created_at`                 | `(assignee, created_at, id)`                   |
| `status_code =`, `region =`, sort `created_at`  | `(status_code, region, created_at, id)`        |
| `status_code =`, `channel =`, sort `created_at` | `(status_code, channel, created_at, id)`       |
| no filter, sort `item_count`, then `total`      | `(item_count, total, id)`                      |
| text match on `customer_name`                   | `gin (customer_name gin_trgm_ops)`             |
| search over `customer_name`, `order_number`     | one trigram GIN over both, joined with a space |

`validateGridDef` rejects a sort index with no sort, one that sorts on a nullable or an array field, filters on an array field, puts a field in both lists, names the key in its sort, repeats a field or orders by more than `SORT_MAX` columns; a text index on a field that is not plain text and an array index on one that is not an array; an index declared twice, a field the def lacks and a timestamp in the search. It requires an index `{ filter: [], sort }` whose `sort` is exactly the `defaultSort` fields, in order, and a `defaultSort` of one to `SORT_MAX` known, distinct fields that all run one way.

### One declared index, one `CREATE INDEX`

- `generateGridMigration` derives the DDL: the filter columns, then the sort columns, then the key column (`def.key`, `id` by default); one trigram GIN index over the search columns joined with spaces; one GIN index per `{ text }` and `{ array }` member; then the aggregate table, its functions and its three triggers. The file is safe to re-run. `listGridMigrationSteps` gives the same thing as steps to send one at a time, and `listTableMigrations(defs)` merges every def on a table into one migration, with an index two defs share written once.
- **Indexes are built `CONCURRENTLY`**, each as its own statement outside any transaction, so a build never blocks writes. `{ concurrently: false }` turns that off for a migration runner that insists on one transaction.
- **The aggregate backfill takes no lock across its scan.** It runs in three short steps, keyed by every aggregated column. The first installs the triggers in a mode that keeps the aggregate current and also logs each change to a `_pending` table. The second reads the whole table in one `REPEATABLE READ` snapshot, writes the counts into `_pending`, and deletes the logged changes it can see, which are exactly the ones already in its snapshot. The third replaces the aggregate with that count plus the changes logged since, and switches the triggers to write to the aggregate only. The table lock is held for the trigger swap and for the replacement, never for the scan, and a test runs the three steps with writes between each and a transaction open across the scan. The aggregate stays current throughout, so a run that stops after any step leaves a table whose aggregate still follows every write. Run the steps again, from the top or from the one that failed: a finished step does nothing the second time, and the third refuses to run before the second has counted. An existing `listAggregateObjects(def).pending` table means a migration half done. `CREATE TABLE IF NOT EXISTS` never changes the key, so changing the aggregated fields of an existing grid needs a new `aggregateTable` name.
- **A name past Postgres's 63 characters is shortened**, to its first 54 characters and an eight-character hash of the whole name. Postgres would otherwise truncate it silently, two long names could collide, and the second `IF NOT EXISTS` would do nothing. `validateGridDefs(defs)` checks every def and that no index name is declared with two definitions.
- `listMissingIndexes` compares the def with `pg_indexes` by method and column order, not by name; a partial index never counts, and neither does one a failed concurrent build left invalid, when the caller passes `valid`. `listAggregateObjects` names the aggregate table's columns, functions and triggers for the same check.
- `getIndex` decides whether an ordered query is declared (`isQueryIndexed` adds the search). The set of filter fields must match exactly, a range must sit on the index's `sort[0]`, a number or a date, and the search combines only with filters a `filter` index answers.
- `gridDefCapabilities(def)` wraps the same functions for the client, so the two cannot disagree. Both are core's; `validateGridDef` and `describeIndex` stay in the Postgres package, because their rules and their words are Postgres's.

### The UI allows only declared indexes

Every bound control renders from `listAvailability(def, query, context)` and writes through `applyAction`, which refuses an action whose result the capabilities do not answer. `context` is the capabilities plus whether every search match is loaded. Choosing sort `total` disables region, channel and customer; choosing a status leaves only the sorts a status index supports. A disabled control carries the reason from `explainUnavailable`, rendered through the messages: in its `title` in the filter bar, as text in the sidebar. `enumerateReachableStates` walks the same two functions from the default query, with one and with several values per field, and a test asserts that every reachable state is a declared index and every declared index is reachable.

### The server refuses the rest

`buildPageSql`, `buildCappedCountSql`, `buildExactCountSql` and `buildCappedTotalSql` call `assertDeclared` before any SQL exists. an unindexed query, an unknown field, a value outside its type, more values than a field's cap or an undecodable cursor throws `QueryRejected`, which carries a code and params and which `createGridHandler` returns as a 400. Values are bound parameters; identifiers come only from the def and must be plain. A page is capped at 1,000 rows per request whatever the client asks for.

### Keyset paging

A page is `SELECT … FROM orders t WHERE <filters> AND (t.<sort>, t.id) < ($a, $b) ORDER BY t.<sort> DESC, t.id DESC LIMIT n + 1`; with further sort columns the row comparison and the `ORDER BY` hold them all, before the key. The extra row says whether a next page exists and never reaches the client. There is no offset anywhere, so a deep page costs the same as the first. Timestamps cross the wire as microsecond ISO strings so a cursor round-trips exactly. `walkGridPages` is the same loop as an async generator, and `walkExportPages` is that walk behind the export limit.

### Search

The search is `(<columns joined with spaces>) ILIKE '%term%'` through the trigram GIN index, with `enable_seqscan = off`. It is the one filter whose cost follows the match count rather than the page size, so:

- the server gives it a 120 ms statement budget and refuses a term that exceeds it with a 400 `too_broad`
- it returns at most 500 rows, unordered, with no cursor
- it combines with the filters an index answers as equalities (`any_of`, `blank`, `not_blank` and `equals` on an indexed field, several values and a rewritten `none_of` included): each is one more clause on the same statement, under the same budget and limit, and no extra index is built
- every other filter and Match any are unavailable while it is active, and it is unavailable while one of them is
- the count and the totals are capped at the 500-row limit, and the facet counts hide, since a search is never an aggregate query
- when all matches arrive under the cap, the client sorts them in memory and the sort controls come back; over the cap they stay disabled, with the reason

### Query state

`createQueryStore` is one external store in core holding the filters, the combinator, the search, the sort, the group, the keyset cursor and the view. `QueryGridProvider` creates it from the URL and builds the stores beside it that subscribe to it: the row store (`createRowStore`), the count, the total, the facet counts and the lookup labels from core, and the column state. Each starts fetching only when a part subscribes. Every store is `createStore` over one emitter, read through `useSyncExternalStore`; the count, the total and the facet counts are one `createQueryResource` each; no component holds a copy of the query, and the base components never see a store.

### Counts

- An aggregate query (no search, not Match any, every filter a non-null `any of` on `status_code`) reads the aggregate table: exact, one row per status, summed over the selected statuses.
- Any other query counts inside `LIMIT 10001` and shows `10 000+` above the cap.
- The exact count runs only from the Exact count button, under a 60 s statement timeout.
- The facet panel shows counts only for an aggregate query, because the aggregate answers nothing else. They reload on every filter change, and the status counts ignore the status filter itself.

### Totals

`totalFields` lists the money or integer fields the footer sums, one cell per field. `/total` answers one result per field, and only in the two cases an index or the aggregate answers:

- **From the aggregate table.** The query is an aggregate query (nothing, or one or more statuses): the aggregate table holds one `<field>_sum` column per total field, and the totals are one `SUM … GROUP BY` read of it.
- **Live, under the cap.** The filtered result has at most 10,000 rows: one query sums every total field over the index scan, which stops at row 10,001. With one plain value per field that scan is read in sort order; with several values, not empty or Match any it is capped unordered, like the count, so it reads the matching rows and never walks a sort index to its end.

Each cell also shows the average, the sum over the row count from the same read (`avg 617.28`), and none over no rows. Any other filter shows `No total for this filter` with the reason, which the server sends per field as `over_cap` and the cap. The aggregate table is maintained by three row triggers, on insert, delete and update of the status or of a total field. A total added to a def is a new aggregate column: run the generated migration again, and the new sum is exact once its switch step has run.

### Parts

| Part                                                       | Reads                                                                       | Writes                                      |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------- |
| `FilterBar` (`SearchFilter`, `FieldFilter`, `SortControl`) | query, availability, capabilities                                           | filters, sort                               |
| `FilterSidebar`                                            | query, availability, with each reason shown                                 | filters, sort                               |
| `FilterChips`                                              | query                                                                       | clears one filter, the sort, or everything  |
| header sort and filter controls                            | query, availability                                                         | sort, filters                               |
| `FacetPanel`                                               | query, availability, the facet counts of its `field`                        | that field's filter                         |
| `CountDisplay`                                             | count store                                                                 | exact-count request                         |
| `TotalFooter`                                              | total store                                                                 | –                                           |
| `DataGrid`, `ColumnsMenu`                                  | row store, query, column state                                              | sort, filters, column state                 |
| `DataGrid.Selection`, `ExportButton`                       | the grid's selection, the count; the query, the visible columns, the limits | the selection; nothing: it downloads a file |
| `CardList`                                                 | row store                                                                   | –                                           |
| `StatusBoard`                                              | query, the facet counts of `laneField`, one keyset row store per lane       | the lane of one row, through the server     |
| `ViewSwitch`                                               | view                                                                        | view                                        |

The table is the bound wrappers in `./ui`. Each renders the base component of the same name from `./components` with props read from the provider.

### Controls

Every control is a UI SDK component: Select, in `multiple` mode where a field takes several values (status, region, channel, sort), Combobox with async options and chips (the customer picker), Date Picker in range mode (created), Number Input (total range), Input (search), Popover (header filters, Columns menu), Drawer (filter sidebar), Checkbox (column visibility, select all), Menu (row actions), Segmented Control (view switch) and Button. The package holds no primitives of its own, no native `<select>` or date input, no Tailwind and no table library.

### Grid

- UI SDK supplies the behaviour: `createVirtualizer` (measured variable heights, `onEnd` loads the next keyset page), `createGridFocus` and `createCellRange` (arrows, Home/End, Page keys, Shift ranges, copy as TSV across unmounted rows), `createSelection` (row checkboxes, Shift extends, select all loaded), `createReorder` (column headers and, on a manually ordered list, rows, by pointer and keyboard), `createMenuController` (one actions menu for every row) and `bindDrag` (column resize).
- One part per row; cells are plain elements bound to the focus registry from the row's `bind`.
- Column state is one small array, `{ key, width, visible, pinned }[]`. The base grid holds it itself unless it is given `columns` and `onColumnsChange`; under the provider it lives in one store, so the grid and a `ColumnsMenu` mounted elsewhere share it. It persists through a host-supplied `ColumnPersistence` (`load` and `save`, sync or async); under the provider `localStorage` is the default, keyed by `def.id`, and `NO_PERSISTENCE` turns it off. It is restored after mount, so the server render and the first client render agree.
- Saved views live in a second store beside the column store, persisted through a `ViewPersistence` keyed the same way. Each holds the query string `encodeStore` writes and the column array, so modified is one string and one array compared; applying goes through `readUrlState` and the query store, never the URL.
- Pinned columns and the select column are `position: sticky` on `inset-inline-start`; the header row is sticky to the top. The Columns menu shows, hides and pins.
- **Header menu.** Each header has a menu button: sort ascending or descending, add to or remove from the sort, pin or unpin, hide, and Filter… when the grid passes a header filter for the column (it opens in a popover on the header). A sort the data cannot answer now is listed disabled with its reason, the same as the header's sort button. One UI SDK Menu serves every header.
- **Quiet headers.** A header's sort arrow and menu button show on hover or focus inside it. A sorted column keeps its arrow, a filtered column its button, and a touch screen (`hover: none`) shows them all.
- **Cut-off cells.** A cell whose text is cut off shows its full value in a UI SDK Tooltip on hover and on keyboard focus. One tooltip serves the grid, opened from listeners on the scroller, so no cell gets a part of its own.
- Every mutable UI SDK object is read through `useSyncExternalStore` or a part's `state` / `children` function.

### Column resize

The handle on a header's inline-end edge is a focusable `separator`. `bindDrag` tracks the pointer with a 3 px threshold and Escape to cancel. One pure rule serves pointer and keyboard: the new width is the start width plus the delta, clamped to 60–600 px, with the delta's sign and the arrow keys flipped when the grid runs right to left. Arrow keys on the focused handle step 10 px, 50 px with Shift, and Escape restores the width the gesture started from.

### Status board

The base `StatusBoard` knows lanes, `onMove` and `canMove` and nothing else. The bound one is one lane per status over the `status_code =` indexes, so it stays inside the declared indexes: a region or channel filter narrows every lane, a status filter leaves the selected lanes, and a search, range or customer filter makes the board unavailable. Each lane is its own query store and keyset row store of 50, behind its own virtualiser. Core's `createBoardStore(def, source, laneQueries)` owns the lane row stores, loads the transitions once per source and moves a row between two lanes; `useQueryGridActions().moveRow(board, move)` runs the move, patches the grid's own row store and reloads the count, the total and the facet counts. The wrapper only renders. `createTransfer` moves a card by pointer or keyboard; `accepts` reads the transitions, so a column a status cannot move to is skipped, and a drop outside the column the card is shown in puts it back. A drop posts to the host, which updates the row only where its transitions allow it and answers 409 otherwise; the aggregate triggers then move the two counts and sums.

## Decisions

| Decision                                                                                                        | Why                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A range off the sort column runs only over a narrowed set                                                       | One index cannot serve a range on one column and an order on another, so the range is a filter over rows an index has already bounded                                                          |
| An OR across fields, a contains and a group by a field that is not aggregated also run only over a narrowed set | None has an index at any size; bounding the rows they read bounds their cost whatever the table holds                                                                                          |
| The narrowed-set limit defaults to 100,000 rows and a host may raise it                                         | At that size every expensive operation and a live GROUP BY measured well under 500 ms at p95; the number is a latency choice, so it is the host's to change                                    |
| A text filter on a field with a trigram index keeps the grid's order and paging, under the search budget        | The planner walks the sort index for a common term and reads the trigram index for a rare one; the budget refuses the term neither answers in time                                             |
| A text filter with an index joins the narrowed set when anything else in the query needs it                     | A narrowed core is counted up to the limit, and that count must stay a plain index scan                                                                                                        |
| A negation keeps a blank cell                                                                                   | Not between, not contains, not equals and none of all mean "anything but", and a blank cell is anything but                                                                                    |
| Text equality and is not compare the exact text                                                                 | Lowering a column would take its plain index out of use                                                                                                                                        |
| A scope is a wrapper around the data source, read once                                                          | The server needs nothing new, the user's query stays the user's, and a grid under another scope is another grid with its own rows                                                              |
| Blank mixes with real values in an `any_of` list                                                                | `col = ANY(…) OR col IS NULL` measured inside the page budget; `not_blank` is an operator of its own                                                                                           |
| `none_of` on fixed values is rewritten in the browser                                                           | The server needs nothing new, and `<>` has no index to read                                                                                                                                    |
| The search combines with equality filters and not with a range                                                  | A filter is one clause more on a statement the budget already bounds; a range beside it measured over the budget in the tail                                                                   |
| Limits are set on the server and sent to the browser                                                            | A cap the browser assumed would drift from the one the server enforces                                                                                                                         |
| An equality filter takes up to `maxValues` values, and an index can refuse more than one                        | `= ANY` over an ordered index is fast only when the planner can still read the order from an index; the benchmark decides per index                                                            |
| The contract lives in one React-free core that both other packages import                                       | The encoder and the decoder cannot drift, and the server installs no React                                                                                                                     |
| The object a source describes itself with is `DataSourceCapabilities`                                           | `RunnableQueries` named only `canRun`, while the flags and field lists describe the source, not queries; bare `Capabilities`, the name before commit `1e5dce4`, did not say whose capabilities |
| Core and the server send codes and params, never sentences                                                      | The words belong to the app's language, and only the React package knows it                                                                                                                    |
| Base components take props and know no query                                                                    | They are usable for any list, and the constraint is one layer on top instead of a condition inside every part                                                                                  |
| A nullable column is never a sort                                                                               | The NULL-safe keyset predicate is an `OR`, which loses the index range scan on a deep page                                                                                                     |
| A composite order is answered by an index only when every column runs the same way                              | One btree read forward or backward gives one direction; mixed directions need a `DESC` column in the index and a keyset written as a union of ranges                                           |
| A further sort column with no index runs over the narrowed set, and the first column keeps its index            | The rows are bounded before they are sorted, and the bound on the first column lets a deep page start at the cursor                                                                            |
| An export is counted up to its limit before the first page is read                                              | A refusal has to be a status and a code, and a response that has started streaming can only stop                                                                                               |
| The export limit is a row count the server sets                                                                 | An export costs what it sends: the limit is the longest request a host will hold open, so it is the host's number                                                                              |
| A CSV text cell that starts like a formula is led by an apostrophe                                              | A spreadsheet runs `=`, `+`, `-` and `@` cells; the apostrophe is the form the spreadsheets themselves show as text                                                                            |
| Everything matching is selected as the query, not as ids                                                        | The ids of 620,000 rows are a query the page never needed; the filter already names them, and the host's action runs it on the server                                                          |
| The row actions are one UI SDK Menu for the grid, with a trigger a row                                          | One menu instance a row costs frames while scrolling; a controller with the row as its payload keeps UI SDK's keyboard and focus                                                               |
| A manual order is a hidden decimal column, and a move writes the halfway value to one row                       | A move then costs one indexed read and one write at any table size; renumbering is left to the rare gap that runs out, and then to the few rows packed in it                                   |
| A stored def is rebuilt from known keys and never names a table                                                 | JSON from a database is input: an unknown key is an error, not a pass-through, and storage stays the host's code                                                                               |
| The search returns 500 unordered rows and no cursor                                                             | A bitmap scan has no order; ordering it means a Sort over every match                                                                                                                          |
| The search is refused past 120 ms                                                                               | Its cost follows the match count, so only a time budget bounds it                                                                                                                              |
| Setting the search returns to the default sort                                                                  | A capped result has no order; a complete one is sorted in memory by the default sort first                                                                                                     |
| The search covers customer name and order number, not email                                                     | `orders` carries no email column; the demo database is already about 524 MB of the Free plan's 1 GB cap                                                                                        |
| The live total orders its inner scan by the index and runs with `enable_sort = off`                             | The plan is then always an index scan that stops at row 10,001; left alone the planner picks a sequential scan or a sort, bounded only by luck                                                 |
| Clearing a filter falls back: same sort, then the default sort, then the default query                          | The result must stay a declared index                                                                                                                                                          |
| The URL carries the cursor the row store starts from                                                            | A view is shareable; changing a filter or sort resets it                                                                                                                                       |
| A filter, sort or view change is a new history entry; the search replaces the current one                       | Back should undo the last deliberate change, not every search term tried on the way                                                                                                            |
| URL state goes through nuqs, inside the provider only                                                           | Back, Forward, router navigations and throttled writes are a library's job; the parsers sit on core's codec, so the server still reads one format                                              |
| The aggregate backfill reads one snapshot instead of working in batches                                         | It is exact with no table lock; batches would need a watermark every write reads for ever                                                                                                      |
| Facet counts hide unless the query is an aggregate query                                                        | Only the aggregated fields have exact counts at any size                                                                                                                                       |
| The filter sidebar is a non-modal Drawer                                                                        | The grid stays in view and usable while filters change                                                                                                                                         |
| Grid rows use a behaviour-driven `role="checkbox"` cell, not a Checkbox per row                                 | One primitive instance per row costs frames; selection is UI SDK's `createSelection` either way                                                                                                |
| The exact count is unbounded but opt-in                                                                         | It never runs on the request path                                                                                                                                                              |
| UI SDK components keep UI SDK's own stylesheet; the package styles only its own elements, on `--ui-*` tokens    | A consumer restyles by repointing one set of tokens instead of overriding the package's selectors                                                                                              |
| The package is compiled with the React Compiler and ships no `useMemo`                                          | A consumer's compiler does not reach into `node_modules`                                                                                                                                       |
| The demo dataset is 620,000 orders on Neon, with the 10M run local                                              | The Free plan caps a project at 1 GB, the demo uses about 524 MB, and 10M orders with their indexes are 6.9 GB                                                                                 |

## Cost at scale

- **Storage per index.** At 10M orders the heap is 1.7 GB and nine ordered indexes are about 510 MB each; the trigram index was 237 MB over one column. Indexes scale with the table: at 620,000 rows the same ratio holds, 128 MB of heap under 378 MB of indexes: 24 MB for a two-column index, 29 MB for the `assignee` one, 39 MB for a four-column one and 32 MB for the search trigram index over two columns. Roughly three times the heap for ten ordered indexes is why indexes are declared deliberately, per grid, and never generated per column.
- **Write amplification.** Each insert maintains every index plus the primary key, twelve index writes here, and each status change rewrites the indexes that carry `status_code`. Write cost is proportional to the index count.
- **The aggregate.** One aggregate-row upsert per insert or delete, two per change of an aggregated or a total field. Each total field is one more column in that same upsert, not another statement. An aggregate row is a hot row under concurrent writes to one status, and two concurrent status moves in opposite directions take their row locks in opposite order.
- **Rollout.** Indexes ship as migrations, built `CONCURRENTLY`, so a build takes roughly twice as long as a plain one and never blocks writes; a build that fails leaves an invalid index to drop before the next run. The aggregate backfill is one snapshot read of the table, with two brief table locks around it. The 10M build took 117 s for all ten indexes, built plainly.
- **Many tables.** Every declared index is a real index and every aggregate is three row triggers, on every table that has a grid. That is the price of principle 1, not a defect: two hundred tables with ten indexes each are two thousand indexes to build, store and write through. The tooling takes all the defs at once and gives one migration per table, but nothing makes the indexes cheaper. Declare an index because a screen needs it.
- **Several values per field.** `= ANY` has no single index order to read. The planner either walks the sort index and filters, which is fast when the values are common, or collects the matches from the equality index and sorts them, which is fast when they are few. Between the two the cost grows with about the square root of the table. At 620,000 rows every case is a few milliseconds; where a page misses the budget on your data, lower the field's `maxValues`.
- **Request path.** One interaction is one indexed page read, one capped count and one statement for every total, each bounded by the page size or the cap.
- **The narrowed set.** A narrowed query costs the count of its core, up to `narrowLimit` rows of an index-only scan, and then one pass over at most that many rows. Both repeat on every page, count and total, so the limit is a latency setting: it is the worst case a user waits for, and it does not grow with the table.
- **The weak point.** The search is bounded by a timeout, not by the index, and its threshold falls as the table grows. On a wide table at scale, search a narrow table and feed the result into an equality index, as the demo's customer picker does.

## Benchmarks

### Budgets

Each budget, what holds it, and the worst result on 620,000 orders for 0.4.0.

| Budget                                    | Value          | Enforced by                          | Worst measured (p95)                               |
| ----------------------------------------- | -------------- | ------------------------------------ | -------------------------------------------------- |
| Page, capped count, live total            | 150 ms         | the benchmark's pass bar             | 34.03 ms (five rare statuses in five rare regions) |
| Search, alone or with an equality filter  | 120 ms         | `searchBudgetMs`, refused past it    | 18.92 ms (`Mokoena` with a region and a channel)   |
| Expensive operation over the narrowed set | 500 ms         | the benchmark's pass bar             | 314.08 ms (match any at 100,000 rows)              |
| Narrowed-set size                         | 100,000 rows   | `narrowLimit`, refused past it       | none                                               |
| Capped count and total                    | 10,000 rows    | `countCap`                           | none                                               |
| Search result                             | 500 rows       | `searchLimit`                        | none                                               |
| Any statement (demo executor)             | 5 s            | `SET LOCAL statement_timeout`        | none                                               |
| Exact count (button only)                 | 60 s           | its own statement timeout            | none                                               |
| Per-release check                         | about 1 minute | `db:bench:quick`, 45 cases at 5 runs | 45 of 45                                           |

The quick check runs every release. The full `db:bench` (239 queries, about an hour against Neon) runs on demand.

### Method

`bun run --filter demo db:bench`: 30 runs per query after 3 warm-ups. Time is planning plus execution from `EXPLAIN (ANALYZE)`, so it is server-side and excludes the network. Each table shows the slowest variant per index. With one value per field the pass bar is p95 under 150 ms, an index scan, no Seq Scan and no Sort node. With several values per field it is the same budget and no Seq Scan; a Sort is allowed and reported, because `= ANY` has no single index order to read.

### Neon, 620,000 orders

Postgres 18.7 on a Neon Free-plan compute, 0.25 to 2 CU, measured 2026-11-15 for 0.4.0. The run of 2026-11-16 adds 12 queries on the `customer_name` text index and all 230 pass; the linked file holds that run, and the figures below are the 0.4.0 run's. All 218 queries pass: 80 with one value per field, 92 with several, the counter-table read, 15 with empty values, 25 searches with an equality filter and 5 over a narrowed set. [`apps/demo/db/bench-results.md`](apps/demo/db/bench-results.md) holds each one with its plan. The run of 2026-11-17 adds the composite order (6 queries), a second sort column over the narrowed set (2) and an export at its limit (3), and all 239 pass: the composite order pages at 0.98 / 1.15 ms worst, its capped count at 2.72 / 2.90 ms and its live total at 2.99 / 3.36 ms, each an index scan on `auto_orders_item_count__total`.

| Index                                           | Page variants                          | Worst page p50 / p95 (ms) | Worst capped count p50 / p95 (ms) | Worst live total p50 / p95 (ms) | Plan              |
| ----------------------------------------------- | -------------------------------------- | ------------------------- | --------------------------------- | ------------------------------- | ----------------- |
| no filter, sort `created_at`                    | first and deep, both directions, range | 0.96 / 1.17               | 2.73 / 3.01                       | 12.96 / 17.40                   | Index Scan        |
| no filter, sort `total`                         | first and deep, both directions, range | 0.97 / 1.08               | 2.74 / 2.98                       | 13.01 / 16.73                   | Index Scan        |
| `status_code =`, sort `created_at`              | first and deep, both directions, range | 0.99 / 1.09               | 4.45 / 11.68                      | 12.90 / 15.26                   | Index Scan        |
| `status_code =`, sort `total`                   | first and deep, both directions, range | 1.00 / 1.13               | 4.41 / 6.19                       | 12.63 / 14.55                   | Index Scan        |
| `customer_id =`, sort `created_at`              | first and deep, both directions        | 0.95 / 1.08               | 2.74 / 3.08                       | 12.76 / 15.23                   | Index Scan        |
| `region =`, sort `created_at`                   | first and deep, both directions, range | 1.01 / 1.22               | 2.79 / 4.74                       | 12.63 / 18.36                   | Index Scan        |
| `channel =`, sort `created_at`                  | first and deep, both directions        | 0.86 / 2.05               | 6.16 / 6.66                       | 13.19 / 15.65                   | Index Scan        |
| `assignee =`, sort `created_at`                 | first and deep, both directions, range | 0.92 / 1.72               | 2.74 / 2.85                       | 10.34 / 11.79                   | Index Scan        |
| `status_code =`, `region =`, sort `created_at`  | first and deep, both directions        | 0.93 / 1.13               | 2.89 / 3.23                       | 12.94 / 17.12                   | Index Scan        |
| `status_code =`, `channel =`, sort `created_at` | first and deep, both directions        | 1.02 / 1.11               | 2.87 / 3.09                       | 12.55 / 14.04                   | Index Scan        |
| search over `customer_name`, `order_number`     | 8 terms                                | 15.96 / 16.85             | none                              | none                            | Bitmap Index Scan |

- A deep page starts 200,000 rows into the result, or 20,000 or 1,000 where the filter leaves fewer, and costs the same as the first page.
- The live total is the capped sum behind the footer: one index scan that stops at row 10,001 and sums both of the orders grid's total fields, `total` and `item_count`, run with `enable_sort = off`. Its plan is an Index Scan on its own index in every case.
- The counter-table read that answers the facet counts, the count and every total of a facet-only query is 0.24 / 0.31 ms: one row per status.
- Search by term, p95: `12345` 0.6 ms, `Smith` 3.2 ms, `Mokoena` 9.1 ms, `Zanele Dlam` 9.5 ms, `ena 4` 10.4 ms, `mok` 11.5 ms, `a M` 16.9 ms.
- `---` holds no trigram the index can use, so it would recheck every row. The server refused it at the 120 ms budget in all 33 runs. That is the refusal the budget exists for.

Several values per field, on the same data. Each index with an equality field is run with 2, 5 and the field's cap of values (20, or every value an enum has), taken from the most common values and then from the rarest, as a first page and as a capped count.

| Index                                           | Queries | Worst page p50 / p95 (ms)      | Worst capped count p50 / p95 (ms) | Page plans                                  |
| ----------------------------------------------- | ------- | ------------------------------ | --------------------------------- | ------------------------------------------- |
| `status_code =`, sort `created_at`              | 12      | 6.30 / 6.77 (2 rare)           | 4.39 / 5.42                       | Index Scan on the sort index                |
| `status_code =`, sort `total`                   | 12      | 7.88 / 9.25 (2 rare)           | 4.43 / 10.96                      | Index Scan on the sort index                |
| `customer_id =`, sort `created_at`              | 12      | 5.23 / 8.84 (2 common)         | 1.05 / 4.15                       | Index Scan for common values, Sort for rare |
| `region =`, sort `created_at`                   | 12      | 15.24 / 24.80 (2 rare)         | 3.79 / 6.92                       | Index Scan on the sort index                |
| `channel =`, sort `created_at`                  | 8       | 4.45 / 5.04 (2 rare)           | 4.25 / 8.29                       | Index Scan on the sort index                |
| `assignee =`, sort `created_at`                 | 12      | 9.79 / 12.60 (2 rare)          | 2.77 / 3.00                       | Index Scan on the sort index                |
| `status_code =`, `region =`, sort `created_at`  | 12      | 27.55 / 34.03 (5 rare of each) | 5.10 / 8.79                       | Index Scan, one Sort                        |
| `status_code =`, `channel =`, sort `created_at` | 12      | 3.53 / 3.81 (2 rare of each)   | 4.81 / 8.03                       | Index Scan, one Sort                        |

- No index misses the budget.
- The planner picks between two plans. With common values it walks the sort index and filters. With rare ones it reads the matches from the equality index and sorts them: 20 rare customers are 1.7 ms. The slow middle is a handful of rare values that match a few thousand rows: five rare statuses in five rare regions take 34 ms.
- That middle grows with about the square root of the table, which is why the cap exists. See "Cost at scale".

Empty values, on the nullable `assignee` field (18% of orders have one). The bar is the p95 budget alone, and the plan is recorded.

| Filter                      | First page p50 / p95 (ms) | Capped count p50 / p95 (ms) | Capped total p50 / p95 (ms) |
| --------------------------- | ------------------------- | --------------------------- | --------------------------- |
| empty                       | 0.89 / 0.97               | 2.71 / 2.97                 | 15.18 / 16.68               |
| not empty                   | 1.66 / 2.07               | 2.71 / 2.88                 | 3.48 / 56.84                |
| empty or the commonest name | 0.88 / 1.03               | 3.38 / 3.70                 | 3.60 / 6.86                 |
| empty or the rarest name    | 0.90 / 0.98               | 3.35 / 3.58                 | 3.59 / 5.80                 |
| empty or every name         | 0.84 / 1.01               | 3.53 / 4.04                 | 3.75 / 4.14                 |

- Empty beside real values stays far inside the 150 ms page budget, which is why the two mix.
- A mixed list has no single index to read, so its count and total are capped unordered and stop at row 10,001. Here empty rows are dense, and the planner reads the table until the cap; with sparse matches it reads them from the field's index.

The search with an equality filter: five terms beside five filters (the largest status, the smallest, every status but the largest as `none_of` sends it, a region with a channel that no index pairs, and an empty assignee), under the 120 ms search budget.

- All 25 answer inside the budget with no run refused. The worst is `Mokoena` with a region and a channel, 14.96 / 18.92 ms; the same term alone is 7.65 / 9.10 ms.
- No index was added for the combination. The planner reads the trigram index and filters, ANDs it with the filter's index, or walks the filter's index when the term is common.
- A range beside the search was measured separately and stays refused: its p95 was within the budget, but in three of the cases 3 to 5 of 14 runs passed 120 ms, when the planner ANDs a wide range bitmap.

The narrowed set: each expensive operation over the 100,000 newest orders, which is what `narrowLimit` allows. Each is the worst case, where nothing matches and the whole set is read. The bar is a p95 under 500 ms.

| Operation                                                  | p50 / p95 (ms)  | Plan                                       |
| ---------------------------------------------------------- | --------------- | ------------------------------------------ |
| the size probe: a capped count of the indexed filters      | 25.12 / 30.16   | Index Only Scan                            |
| contains with no match, first page                         | 58.37 / 67.17   | Bitmap scan of the set, then the filter    |
| a second range with no match, first page                   | 0.22 / 0.26     | Index Scan on the range's own index        |
| match any across two fields, sorted by a third, first page | 296.28 / 314.08 | BitmapOr of the two indexes, then a Sort   |
| group by region: a live GROUP BY with both sums            | 94.83 / 103.25  | Bitmap scan of the set, parallel Aggregate |

- Every operation is under the 500 ms bar at the default limit. Match any is the slowest: it reads all 100,000 rows behind `OFFSET 0` before it sorts them, so that a sparse OR can never walk the sort index to its end.
- The probe runs before every page, count and total of a narrowed query, so about 30 ms is the price of the bound at this size.

### Local, 10,000,000 orders

Measured on the proof of concept this library came from: embedded Postgres 18.6 with 2 GB shared buffers on the build machine, the dataset since deleted. It predates the search index and the live total, so its last row is the single-column name filter that search replaced. All 60 queries passed; [`apps/demo/db/bench-results-local-10m-poc.md`](apps/demo/db/bench-results-local-10m-poc.md) holds each one with its plan.

| Index                                           | Page variants                          | Worst page p50 / p95 (ms) | Worst capped count p50 / p95 (ms) | Plan              |
| ----------------------------------------------- | -------------------------------------- | ------------------------- | --------------------------------- | ----------------- |
| no filter, sort `created_at`                    | first and deep, both directions, range | 0.66 / 1.96               | 2.71 / 3.74                       | Index Scan        |
| no filter, sort `total`                         | first and deep, both directions, range | 0.76 / 2.10               | 1.56 / 2.00                       | Index Scan        |
| `status_code =`, sort `created_at`              | first and deep, both directions, range | 0.82 / 1.50               | 2.29 / 2.58                       | Index Scan        |
| `status_code =`, sort `total`                   | first and deep, both directions, range | 0.64 / 1.13               | 2.11 / 2.89                       | Index Scan        |
| `customer_id =`, sort `created_at`              | first and deep, both directions        | 0.56 / 0.75               | 2.17 / 2.57                       | Index Scan        |
| `region =`, sort `created_at`                   | first and deep, both directions, range | 0.55 / 0.70               | 2.27 / 2.70                       | Index Scan        |
| `channel =`, sort `created_at`                  | first and deep, both directions        | 0.64 / 0.95               | 2.30 / 2.68                       | Index Scan        |
| `status_code =`, `region =`, sort `created_at`  | first and deep, both directions        | 0.59 / 0.80               | 2.20 / 2.79                       | Index Scan        |
| `status_code =`, `channel =`, sort `created_at` | first and deep, both directions        | 0.60 / 0.87               | 2.33 / 2.80                       | Index Scan        |
| `customer_name contains` (POC name search)      | five terms                             | 127.52 / 131.75           | none                              | Bitmap Index Scan |

- A deep page started 2,000,000 rows into the result and cost the same as the first page.
- Search by term, p95: `Smith` 9.2 ms; `Zanele Dlam` 71.1 ms; `Mokoena` 114.5 ms; `mok` 131.8 ms when answered, refused in 28 of 33 runs; `a M` refused in all 33. A refused run is the server returning 400 at the 120 ms budget.
- Ordered indexes cost the same at 620,000 and at 10,000,000 rows. Substring search does not: sixteen times the data was ten to twenty times the time.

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

The demo needs `apps/demo/.env.local` holding `QUERY_GRID_DATABASE_URL`, a direct Postgres 18 connection string (see `apps/demo/.env.example`). It serves on port 3040.

| Script (`bun run --filter demo …`) | What                                                                                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db:setup`                         | schema, seed (620,000 orders and 30,000 customers by default), generated DDL, vacuum                                                                                                                                                               |
| `db:migrate`                       | the schema and the generated steps, one statement at a time, no seeding                                                                                                                                                                            |
| `db:generate`, `db:check`          | writes, or checks, one `db/migrations/0002_query_grid_<table>.sql` per table from the server defs                                                                                                                                                  |
| `test`                             | def validity, the control enumeration with one and several values, migration parity (no database)                                                                                                                                                  |
| `test:db`                          | indexes and triggers exist, keyset pages are gap-free, aggregates and totals stay exact, several values per field                                                                                                                                  |
| `e2e`                              | the browser suite against `next start` on port 3040 (or `E2E_PORT`): refusals, counts, filters, grid, sort columns, export, selection, row open and actions, reorder, views, board, right to left, theme, layout shift                             |
| `db:bench`                         | p50 and p95 of every index with `EXPLAIN (ANALYZE)`, with one value and with several, empty values, the search with filters, each expensive operation over a 100,000-row narrowed set and an export at its limit, written to `db/bench-results.md` |
| `db:bench:quick`                   | the per-release check: a handful of representative cases with 5 runs each, about a minute, nothing written                                                                                                                                         |
| `lag`                              | the editing lag script on the production build, at normal speed and at 4x slowdown; writes `lag/lag-report.md`                                                                                                                                     |

`e2e` needs a production build (`bun run build`) and starts `next start` itself unless one is already listening; run `bunx playwright install chromium` once. Board moves write to the database, so they run after every read-only test.

`bun run test` also runs each package's own tests: core's actions, URL codec, validation, indexes, the availability over them, the board and the in-memory source; the postgres package's def validation, SQL builder and handler; and the React package's column rules, a standalone mount of every base component, and the messages.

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

Before a release, run the quick benchmark; it takes about a minute and fails on any case over its bar:

```bash
bun run --filter demo db:bench:quick
```

The full benchmark (`db:bench`) is not a release step: run it when the indexes, the SQL or the data change.

## Verification record

Every row was observed on 2026-11-15, on the final code after the review passes, on the Neon project (620,000 orders, 30,000 customers, 524 MB, Postgres 18.7). The rows marked 0.4 are the 0.4.0 gates; the gates before them were re-run for 0.4.0 through `bun run test`, `test:db`, `db:bench` and the Playwright suite, and a row keeps its 0.3.0 wording where only a count has since grown. The browser rows were first observed with a scripted agent-browser pass against a local production build (`bun run build`, then `next start` on port 3040). That pass is now the Playwright suite in [`apps/demo/e2e`](apps/demo/e2e), where every row is an assertion: `bun run --filter demo e2e` runs 198 tests on four workers in about three and a half minutes and passed three runs in a row. Where board moves change a status count, the suite compares the page with `/api/orders/count` rather than a fixed number. The numbers group the rows by gate; rows marked 0.3 are the 0.3.0 gates. [`docs/DESIGN.md`](docs/DESIGN.md) holds the design they check.

| #    | Item                                                     | Command                                                                                                                                                                                                  | Observation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 8    | Builds, typechecks, lints, tests                         | `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`                                                                                                                                     | all clean for three packages and the demo; 137 core, 107 postgres, 76 React and 8 demo tests pass; the demo's typecheck runs `next typegen` first; `next build` compiles every route and prerenders the nine `/parts/*` pages                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 1    | Three packages, one contract                             | the `purity.test.ts` in each package; `node -e "import(...)"` of all seven entry points                                                                                                                  | core imports no React, UI SDK, `pg` or DOM global and has no dependency; the postgres package depends on core alone and defines no contract symbol and no copy of `getIndex` or `IndexDef`; all seven entries import in plain Node ESM, and `@kikstart/query-grid-postgres/capabilities` no longer resolves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 8    | DDL generated from the server defs                       | `db:generate`, `db:check`, `db:migrate`                                                                                                                                                                  | ten indexes built `CONCURRENTLY`, then the counter table in three short transactions, written to `0002_query_grid_orders.sql`; the check passes; 14 steps applied to Neon in 4.0 s, adding the `item_count_sum` column and recounting both sums                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 8    | `pg_indexes` check                                       | `test:db`                                                                                                                                                                                                | every declared index has a valid index; the counter table has its columns and `orders` its three triggers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 8    | A missing index fails by name                            | `DROP INDEX orders_qs_region__created_at`, `test:db`, `db:migrate`, `test:db`                                                                                                                            | 1 fail naming `orders_qs_region__created_at`; rebuilt concurrently in 3.9 s; then 28 pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 8    | The counter backfill takes no lock across its scan       | `test:db` (`db/backfill-db.test.ts`)                                                                                                                                                                     | on a scratch table, with writes between every step and a transaction open across the snapshot scan, the counters equal `count(*)` and `sum` per group; the pending table is gone afterwards; a second run under writes stays exact; a run stopped after the first step, after a rolled-back count and after the count keeps the counters equal to the table, and the next run, from the top or from the next step, is exact; the third step refuses before a count; a finished step run again does nothing; a total added later is exact once its switch has run, and the switch refuses until its count; a pending table left by another version is replaced, so writes never trip on its columns                                                                                                                                                                                                                       |
| +    | An aborted request cancels its statement                 | `bun run test` (`grid-handler.test.ts`, the demo's `pg-executor.test.ts`); `test:db` (`db/cancel-db.test.ts`)                                                                                            | every read and both hooks receive `request.signal`; an abort mid-query is a 499 with no body, never `too_broad`, and is not reported, while any other failure on an aborted request still is; on Neon, direct and through its transaction pooler, a `pg_sleep(20)` aborted after 500 ms is cancelled with `57014` well inside 5 s, with and without settings, by its marker from a one-connection cancel pool; the cancel leaves a statement in the same pool and one on another connection under another marker running; `statement_timeout` reads `5s` inside every statement; an abort while the transaction opens still stops the statement; a signal already aborted runs nothing; the pool answers afterwards; an unparseable connection string fails without the password in the error                                                                                                                            |
| +    | Two grids on one page                                    | `bun run test` (`query-grid-provider.test.tsx`)                                                                                                                                                          | with `urlPrefix` each provider reads its own keys from one URL; a change in one is written under its prefix and never reaches the other; without a prefix the two share `q`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 5    | The UI allows only declared indexes                      | `bun run test`                                                                                                                                                                                           | for the test def and the orders def, with the search result complete and capped, with one and with several values: every reachable control state matches an index and every index is reached                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 4    | The server refuses the rest                              | `curl /api/orders?f.channel.any_of=web&sort=total.desc`; `?f.status_code.any_of=nope`; `?limit=abc`; `?limit=100000`; 21 customers; `/nope`; `GET /status`                                               | 400 `unindexed_query`; 400 `invalid_value` with `field`; 400 `invalid_limit`; 200 with 1,000 rows; 400 `too_many_values` with `max: 20`; 404; 405. Every body is `{ error, message, code, params }` with no sentence in it, under `cache-control: no-store` and `server-timing`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 4    | One handler replaces seven routes                        | `bun run test` (26 handler tests); the e2e suite                                                                                                                                                         | every route, 400, 404, 405, 409, 499 and 500, the non-numeric `limit`, the error body, and core's client source driving the handler with the capabilities it built from the def; the demo has one `[[...route]]` file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 8    | Benchmark on Neon at 620,000                             | `db:bench`; `db:bench:quick`                                                                                                                                                                             | all 218 pass: 80 of 80 with one value (worst ordered page p95 2.05 ms, worst capped count 11.68 ms, worst live total 18.36 ms), 92 of 92 with several values (worst page p95 34.03 ms), the counter read at 0.31 ms, 15 of 15 with empty values, 25 of 25 searches with a filter, 5 of 5 over a 100,000-row narrowed set; the quick check runs 30 cases in under a minute and passes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 9    | Capped count, then exact                                 | Paid, Total R 200 to R 600; Exact count                                                                                                                                                                  | `10 000+ rows`, capped; then `10 874 rows`, exact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 9    | Counts from the counter table                            | default query; status Paid                                                                                                                                                                               | `620 000 rows` and `62 275 rows`, each exact from the counter table; facet counts shown, and hidden once another filter is active                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 9    | Totals                                                   | status Paid; Paid in a week of Created; Paid with a Total range                                                                                                                                          | Total R 6 702 835,27 and Items 283 522 from the counter table; Total R 183 138,35 and Items 6 977 summed live over 1,539 rows; no total, with "More than 10 000 rows match and no counter totals this filter.", rendered from `over_cap` and `cap: 10000`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 8    | Counter sums stay exact                                  | `test:db`                                                                                                                                                                                                | the counter table equals `count(*)`, `sum(total)` and `sum(item_count)` `GROUP BY status_code`; inserts, a status move, a total change, an item-count change, a move with a total change, an unrelated update and deletes keep all three exact; `/total` answers one result per total field, and a refusal carries `over_cap` per field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 8    | No own primitives, native controls, Tailwind or TanStack | `grep -rnE '<(select\|input\|button\|textarea)\b\|type="date"' packages/*/src`; `grep -rniE 'tailwind\|clsx\|tailwind-merge\|@tanstack\|components/ui\|shadcn\|lucide' packages/*/src`                   | 0 lines each; the React package imports UI SDK Button, Checkbox, Combobox, Date Picker, Drawer, Input, Number Input, Popover, Segmented Control and Select                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2    | Base components stand alone                              | `bun run test` (20 tests in `components.test.tsx`); `/components`                                                                                                                                        | each of the sixteen base components renders with plain props and no provider, the `DataGrid` parts compose under a `Root` and a part outside one throws; on `/components` sixty rows filter to 40 and 20 by facet and chip, sort by price and resize, with 0 requests to `/api` and no query state on the page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 3    | Bound wrappers render the base components                | `bun run test` (`components/purity.test.ts`)                                                                                                                                                             | no file under `components/` imports a provider hook or names a query, source or URL function                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 6    | Every string is a message                                | `bun run test` (`purity.test.ts`, the messages tests)                                                                                                                                                    | no JSX text or literal label outside `messages.tsx`; plurals through `Intl.PluralRules` (Welsh gives `two` and `few`); a provider's overrides replace the defaults in the grid, the count and the chips, and keep the ones they do not name; the provider's locale formats every count, sum and money value, in the field's currency or else the provider's, and with neither a plain two-digit number; a nested provider keeps the locale and messages it does not set                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 9    | Filter sidebar                                           | open it on Paid sorted by Total; toggle the direction; clear Status                                                                                                                                      | seventeen controls, four disabled with their reasons as text; both changes reach the shared query, the chips, the count and the URL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 9    | Chips and Reset                                          | Shipped and Gauteng; remove Region; Reset                                                                                                                                                                | three chips; the Region chip leaves and the counter count returns; Reset restores the default query and disables itself                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 14   | Several values per field                                 | Status Paid and Shipped; remove Paid from the chip; facet Refunded and Failed; All; open `?f.region.any_of=gauteng&f.region.any_of=limpopo&f.status_code.any_of=paid`; the board                         | the URL repeats `f.status_code.any_of`; one chip lists both values, each with its own remove; `155 733 rows`, R 16 666 541,61 and 709 858 items, each the sum of two counters; only those statuses in the rows; three facets give `112 044 rows`; the URL restores two regions; the board shows the two selected lanes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 14   | Several values, on the database                          | `test:db`; `db:bench`                                                                                                                                                                                    | a page under `= ANY` equals `IN` in keyset order; counts and totals of two statuses are the sum of their counters; three customers are one array parameter; 21 values never reach the database; 80 of 80 benchmark cases pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| url  | URL history through nuqs                                 | Paid, Gauteng, sort, List in a fresh tab; Back four times; Forward; two searches; a `<Link>` to the board; Back, Forward                                                                                 | four entries added; each Back undoes one change and the grid refetches; Forward restores Paid; the searches add no entry; the link opens the board and survives Back and Forward; a deep link is server-rendered with its chips and view                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 9    | Search                                                   | `zanele dlamini`; sort by Total; `123456`; `mok`; `ab`; `---`                                                                                                                                            | 34 rows of one customer, sorted in memory; order 123456 alone; `500+ rows` with the sort disabled and its reason; a hint for two characters; refused with `too_broad`, for the page, the count and the total                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 9    | Customer picker                                          | type `mokoena` in the Combobox, pick the first, pick another; reload                                                                                                                                     | 20 customers listed from the server; the list stays open; two chips in the input and two values in the URL; the filter chip names both customers; all restored after a reload                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 9    | Resize rule                                              | `bun run test`                                                                                                                                                                                           | clamps at 60 and 600, both directions, a drag measured from the start width, 10 px and 50 px keyboard steps, Escape restoring the start width, and all of it mirrored right to left                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 9    | Resize by mouse                                          | drag the Customer handle +100; drag -180 then Escape; drag +900                                                                                                                                          | 200 to 300 px in header and cells, saved; 120 px during the drag and 300 px after Escape; clamped at 600 px                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 9    | Resize by keyboard                                       | focus the handle; Right; Shift+Left; Left twice; Escape; Shift+Right x7; Shift+Left x12                                                                                                                  | 310, 260, 240, then 300 on Escape; clamped at 600 and at 60                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 9    | Resize persists                                          | reload                                                                                                                                                                                                   | the 260 px width is restored in header and cells                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 9    | Resize while scrolled sideways                           | scroll 520 px right and 600 px down; drag the Region handle +80                                                                                                                                          | Region 150 to 230 px; the select column stays at x 1, the pinned Order column and its header at x 41, the header at y 1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 9    | In-memory route                                          | `/memory`: Team Growth, Priority High, search `fix`, sort Budget, add Team Platform                                                                                                                      | 400 rows, then 41, then 5 rows with a Budget sum of $4,640.00 in `en-US` and USD, then 11 with two teams; facet counts follow the filters; no control is disabled; 0 requests to `/api`; the board shows the same rows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 9    | Parts mount alone                                        | `/parts/<part>?f.status_code.any_of=refunded` for all nine parts                                                                                                                                         | each page mounts only its part and shows the shared query; a facet click on `/parts/facets` adds Paid to the query and the URL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 9    | Grid, list and board keep the query                      | Region Gauteng; List; Board; Grid                                                                                                                                                                        | the chip and the URL survive each switch; seven board lanes narrowed by region with counts hidden                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 9    | URL round-trip                                           | open `/orders?f.status_code.any_of=shipped&f.region.any_of=gauteng&sort=created_at.asc&view=list`; open an undeclared URL                                                                                | view, both filters, sort and direction restored; the undeclared URL falls back to the default query and the URL is rewritten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 9    | Virtualised scroll and keyset paging                     | scroll to the end twelve times                                                                                                                                                                           | 6,500 rows in 13 keyset pages, 32 rows mounted, row heights 37 to 78 px with no gap or overlap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 9    | Rows after an in-memory re-sort                          | search `zanele dlamini`; sort Total twice, Created twice                                                                                                                                                 | no gap or overlap between mounted rows in any of the four orders, with rows of 37, 78 and 98 px                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 9    | Arrow keys, range, TSV                                   | click, arrows, Shift+arrows, Ctrl+C, Home, End, Ctrl+Home, Ctrl+End                                                                                                                                      | a 4 by 4 range copies four TSV lines; Ctrl+End reaches row 499 and loads the next page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 9    | Selection                                                | a row checkbox, a Shift-click, select all twice; Space on a focused row checkbox                                                                                                                         | 1, then rows 1 to 6, then 500, then 0; Space selects the row                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 9    | Column reorder                                           | Space, Right, Right, Space on Status; Space, Left, Escape; drag Region onto Created                                                                                                                      | header and body cells move together by keyboard and by pointer; Escape cancels                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 9    | Pin and visibility                                       | Columns menu: hide Currency, show ID, pin Customer; scroll; reload; Reset columns                                                                                                                        | Currency leaves, ID joins, Customer moves beside Order and sticks at x 151 while the grid scrolls 600 px; all three survive the reload; Reset restores the def's layout                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 9    | Board moves                                              | Space, Left, Space on a Pending card; Space, Right, Escape on a Completed card; drag a Paid card onto Shipped                                                                                            | Pending 37,039 to 37,038 and Paid up one from the counter triggers; the Completed card skips to Refunded and Escape puts it back; the dragged card lands at index 3 and both counts move. The moves run through core's `createBoardStore` and the `moveRow` action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 9    | Board refusals                                           | drag a Paid card across Shipped onto Completed; release one in the gap between columns; `POST /api/orders/status` with a Completed order and `pending`                                                   | the card returns to Paid both times and no count moves; 409 `transition_refused` with `to: pending`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 9    | Virtualised board columns                                | scroll the Completed column to its end six times                                                                                                                                                         | 350 cards loaded in keyset pages of 50, 16 mounted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 7    | Right to left                                            | `/rtl`: measure; drag the Customer handle 100 px left; Left, Shift+Right, Escape; Space, Left, Space on Status; drag Region onto Created; scroll; pin Customer; open the sidebar; Paid and Shipped       | the select column is 1 to 41 px from the right edge and the pinned Order column 41 to 151, and both stay there while the grid scrolls; the handle is on the header's left edge; 200 to 300 px, then 310, 260 and 300 on Escape; Status moves one place toward the left by keyboard and Region moves by pointer; pinned Customer starts 151 px from the right; the sidebar opens at x 0 to 368; the first chip is right of Reset and a remove button is left of its value                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 9    | No errors                                                | every e2e test fails on a page error or a console error, a refused request's resource log aside; the `next start` log                                                                                    | none in 198 tests; the log is empty                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 0.3  | Indexes and capabilities in core                         | `bun run test` (core `indexes.test.ts`, `availability.test.ts`; the demo's `orders-grid-def.test.ts`)                                                                                                    | `getIndex`, `indexCapabilities` and the index types come from `@kikstart/query-grid`; every reachable control state of the test def and of `ORDERS_GRID_DEF` matches an index and every index is reached; `createHttpSource(def, basePath)` builds its capabilities from the def's indexes and facet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 0.3  | One def per grid                                         | `bun run test`; `db:check`; `test:db`; the e2e suite                                                                                                                                                     | one `ORDERS_GRID_DEF` object serves the provider, the handler, the migration generator, the benchmark and the DB tests; the migration file still matches it; the status badge `cell` renders in the grid and on the cards                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 0.3  | Allowed and displayed filters                            | `bun run test` (core `query-model.test.ts`, `indexes.test.ts`; `ui.test.tsx`); the e2e suite                                                                                                             | a field def carries no operators; on the orders grid the six filters are the fields its indexes name, with the same ones disabled per query as before; on the tasks grid every field is allowed and the bar and sidebar show the seven named by `fields`, in that order; `children` still replaces them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 0.3  | The board model in core                                  | `bun run test` (core `board.test.ts`, 7 tests; the provider's `moveRow` test)                                                                                                                            | lanes load per facet value; transitions load once per source; a move patches the two lanes with the returned row; a refused move leaves them alone; `moveRow` then reloads the facets, the count and the total                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 0.3  | Compound `DataGrid`, filter variants, containers         | `bun run test` (`components.test.tsx`, `ui.test.tsx`); the e2e suite                                                                                                                                     | the parts compose in any order under `DataGrid.Root`, on the base and the bound side; `EqualsSelect`, `LookupFilter` and `RangeFilter` mount alone; the bound `FilterBar` renders the children it is given; reasons show as text only inside the sidebar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 0.3  | Static shell                                             | `e2e/api.spec.ts`: the HTML before any streamed boundary on `/orders`, `/memory`, `/restyled`, `/rtl`, `/parts/grid`                                                                                     | each shell holds the brand and a skeleton, no grid part and no loading text; the header's theme toggle is the one part in it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 0.3  | No layout shift                                          | `e2e/layout-shift.spec.ts`: twelve grid pages at 1500 by 900 and at 800 by 900, in light and in dark, every `layout-shift` entry counted after the fonts are cached                                      | cumulative layout shift 0 on all 48 loads. On a cold cache Geist can swap in after the first paint and move the header toggle, up to 0.0006                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 0.3  | No flash of the wrong theme                              | `e2e/theme.spec.ts`: a probe in the first animation frame, under OS dark with no choice, OS light with Dark chosen, OS dark with Light chosen                                                            | the right theme and background in the first frame each time; the server HTML has the theme script in `<head>` and no `data-theme`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 0.3  | The theme toggle persists                                | `e2e/theme.spec.ts`: Dark under OS light and Light under OS dark, each with a reload; then no stored choice under OS dark                                                                                | the toggle has Light and Dark only; with no choice it shows and follows the OS theme, live; a choice is stored, pressed and painted after the reload, and clearing it returns to the OS theme                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 0.3  | Every page in both themes                                | `e2e/theme.spec.ts`: thirty pages and the status and date popovers, in light and in dark                                                                                                                 | every page paints its scheme with no console error, and every visible active text reads at WCAG AA (4.5:1, 3:1 when large)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 0.3  | An unknown part is a 404                                 | `curl -o /dev/null -w '%{http_code}' /parts/nope`                                                                                                                                                        | 404, from `notFound()` in a page with static params; the nine known parts are prerendered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 11   | Publish-ready                                            | `npm pack --dry-run` in each package                                                                                                                                                                     | `@kikstart/query-grid` 0.4.0, 63 files, 29.8 kB; `@kikstart/query-grid-postgres` 0.4.0, 19 files, 17.2 kB; `@kikstart/query-grid-react` 0.4.0, 78 files, 74.0 kB; each carries `dist`, its own README and the LICENSE                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 0.4  | Limits are the host's                                    | `bun run test` (core `limits.test.ts`; the handler's limits tests); `e2e/operators.spec.ts`                                                                                                              | nothing passed keeps every default; `limits` on the handler changes the page default, the count cap, the search limit and budget and the narrowed-set limit, each in its own statement; a value that is no positive integer throws when the handler is made; `GET /limits` answers the five numbers and `source.fetchLimits` reads them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 0.4  | Is empty, is not empty                                   | `bun run test` (core `field-values.test.ts`; `sql-builder.test.ts`); `test:db`; `e2e/operators.spec.ts`                                                                                                  | only a nullable field has the two values; `IS NULL`, `IS NOT NULL` and `(= ANY OR IS NULL)` with no value in the SQL; on the database empty and not empty count every row between them and the mix is the union; in the browser `(empty)` and `(not empty)` head the Assignee list, not empty drops the other values and a value drops it, and a field that is never empty allows neither                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 0.4  | Exclude                                                  | `bun run test` (core `query-resolve.test.ts`; `ui.test.tsx`); `e2e/operators.spec.ts`                                                                                                                    | the toggle sends the six other statuses while the URL keeps `f.status_code=!cancelled`; the chip reads `Status ≠ Cancelled`, the count is the table less the cancelled orders from the counter table, a reload keeps the intent, and removing one excluded value keeps the rest; a lookup field has no toggle; the server answers `!cancelled` with 400                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 0.4  | Date presets                                             | `bun run test` (core `query-resolve.test.ts`); `e2e/operators.spec.ts` under the `Pacific/Auckland` time zone                                                                                            | each of the seven presets is whole days in the viewer's zone with both ends included; the URL holds `r.created_at=last-7-days` and the request holds the two instants of local midnight; Custom… shows the date picker and clears the preset; a custom range in the URL opens as Custom…; the in-memory grid takes the same presets; the server answers a preset name with 400                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 0.4  | Search with equality filters                             | `bun run test` (core `availability.test.ts`; the handler's search tests); `test:db`; `db:bench`; `e2e/operators.spec.ts`                                                                                 | a filter narrows `mokoena` from `500+ rows` to the live count under the limit, the matches sort in memory and the facet counts hide; several values, an empty value, an excluded value and two fields no index pairs all combine; a range beside the search is unavailable with its reason and refused by the server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 0.4  | The narrowed set                                         | `bun run test` (core `narrowed.test.ts`, postgres `narrowed.test.ts`); `test:db`; `db:bench`; `e2e/operators.spec.ts`                                                                                    | on 620,000 rows Contains and the Total range are unavailable with `Narrow by Status or Customer account first: 620 000 rows.`; after Status Failed both run, and their rows, count and chips agree with the API; match any unions Failed and Phone and is unavailable for Completed with Gauteng; a URL over the limit is refused with `narrow_first` and shown in the grid; the server counts the core before every narrowed statement; the in-memory grid takes all three with no limit                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 0.4  | Grouping                                                 | `bun run test` (core `groups.test.ts`, postgres `groups.test.ts`, `components.test.tsx`); `test:db`; `e2e/grouping.spec.ts`                                                                              | by Status the seven headers carry the counter table's counts and both sums and a collapsed group requests no rows; opening Failed loads 50 rows by keyset, Load more 50 more, and reopening it fetches nothing; under a Region filter the headers are capped live counts; Region is unavailable until the set is narrowed, then one live GROUP BY whose counts add up to the grid's; `(empty)` is its own group; the headers answer Enter and Space; the in-memory grid groups by any equality field                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 0.4  | The new UI in both themes and right to left              | `e2e/theme.spec.ts`; `e2e/operators.spec.ts`; `e2e/grouping.spec.ts`                                                                                                                                     | the pages with an empty value, an excluded value and a preset, a contains with a second range, match any and groups read at AA in light and in dark; under `/rtl` the Exclude toggle sits on the trailing side of its select, the chips render and the collapsed group chevron mirrors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 0.4  | The reviews                                              | three Opus reviews of `main..HEAD`: correctness, security, simplify                                                                                                                                      | every valid finding applied: a totals query for match any, several values or not empty no longer walks a sort index to its end, a match-any page reads its rows before it sorts, sizes ignore the group, a client grid refuses a group under match any, reserved values on a counted field skip the counters; the shared helpers and the precomputed field lists from the simplify pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 10   | Styling on UI SDK's stylesheet                           | `wc -l`; `grep` for physical properties; the e2e suite; `/restyled`                                                                                                                                      | `packages/query-grid-react/src/styles.css` 707 lines with no `--qg-*` token and no physical `left` or `right`, in CSS or inline; `restyled.css` still 33 lines. Row heights, column widths and every browser observation above match 0.2.0; the one visible change is the grid's status line, whose selection readouts now sit beside the Columns button                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| next | Operators on a range                                     | `bun run test` (core and postgres `operators.test.ts`); `test:db` (`operators-db.test.ts`); `e2e/new-operators.spec.ts`                                                                                  | more than and less than leave the bound's own row out (`<` against `<=` on the orders sort); not between, not equal and not on a day return everything outside, an empty cell included, and the count inside plus the count outside is the whole set; two ranges on one field both apply                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| next | Text operators                                           | `bun run test`; `test:db`; `e2e/new-operators.spec.ts`; `e2e/operators.spec.ts`                                                                                                                          | contains, does not contain, starts with, ends with and is not each return the rows the in-memory source returns; `%` and `_` in a value are plain text; two filters on one field both apply, each with its own chip                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| next | A text index answers at any size                         | `test:db`; `db:bench`; `e2e/new-operators.spec.ts`                                                                                                                                                       | on 620,000 orders `Customer contains mokoena` pages in order with a keyset cursor and no size probe, at 13.7 ms p95 for the page and 22.6 ms for the capped count; the planner reads `auto_orders_customer_name_trgm`; a two-character value shows `3 characters or more` and sends nothing; does not contain and is not are disabled with `Narrow by Status or Customer account first`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| next | New field types                                          | `bun run test`; `test:db` (a 1,500-row table of every type); `e2e/new-operators.spec.ts` on `/memory`                                                                                                    | a boolean filters as Yes / No, an array as has-any-of, a date as calendar days and a decimal with a fraction; each comes back from Postgres as the in-memory source holds it; an impossible day such as `2026-02-31` is a 400, never a cast error                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| next | Array and partial indexes                                | `bun run test` (postgres `operators.test.ts`); `test:db`                                                                                                                                                 | the generated DDL is a plain GIN on the array and `WHERE deleted_at IS NULL` on the partial index; `listMissingIndexes` finds both in `pg_indexes`; `EXPLAIN` reads the array index for an overlap and the partial index for a folder that is not deleted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| next | Every operator against Postgres and memory               | `test:db` (`operators-db.test.ts`)                                                                                                                                                                       | 28 filter combinations return the same row ids in the same order from the SQL and from the in-memory source, with the same exact count, match any and all four new field types included                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| next | Scopes                                                   | `bun run test` (core `operators.test.ts`, react `ui/operators.test.tsx`)                                                                                                                                 | a scope reaches the page, count, totals, groups and narrowed size and never the query, the URL or the chips; its fields have no control and no URL key; Match any is withdrawn; a server grid shows no whole-table facet count under one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| next | Controls allow what the data answers                     | `bun run test`; `e2e/operators.spec.ts`; `e2e/new-operators.spec.ts`                                                                                                                                     | on the whole orders table the text control is open for Customer and lists Note disabled with its reason, and a range the index answers lists not between disabled with the same reason; narrowing by status frees both                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| next | Benchmarks                                               | `bun run --filter demo db:bench`                                                                                                                                                                         | 230 of 230 queries pass on 620,000 orders, the 12 text-index cases among them; none is refused at the budget                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| next | Browser suite                                            | `bun run build`; `bun run --filter demo e2e`                                                                                                                                                             | 206 tests pass, 8 of them new, in light, dark and right to left                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| next | The reviews                                              | a code review, an independent security review and four cleanup reviews of the phase's commits                                                                                                            | ten review findings, six fixed and four recorded as limits in this README; no security finding; the cleanup pass removed a duplicated wrapper, two duplicated builders and a duplicated type, and found one more control that could be refused silently, now disabled with its reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| grid | Several sort columns                                     | `bun run test` (core and postgres `multi-sort.test.ts`); `test:db`; `db:bench`; `e2e/grid-features.spec.ts`                                                                                              | an index with `then` answers its order both ways and nothing else; the page is one row comparison over the whole sort key and reads `auto_orders_item_count__total` with no Sort; clicking Items sorts by Items, then Total, with 1 and 2 in the headers; on the whole table Region's sort is disabled with `Narrow by Status or Customer account first: 620 000 rows.` and the server answers `narrow_first`; after Failed and Phone, Shift+click adds Region, turns it and removes it; a fourth column is a 400; the in-memory grid sorts by any columns, each its own way; Postgres and the memory source return the same ids in the same order for six orders, mixed directions included                                                                                                                                                                                                                             |
| grid | Export                                                   | `bun run test` (core `csv.test.ts`, postgres `export.test.ts`); `test:db`; `db:bench`; `e2e/grid-features.spec.ts`                                                                                       | the whole table is unavailable with `An export takes at most 50 000 rows: 620 000 rows match.` and `/export` answers 400 `export_too_large` with `limit: 50000` from one counter read; Failed and Phone downloads every matching row, the count plus a header, in the visible columns; the file is the memory source's, byte for byte, for four queries; a text cell that starts `=`, `+`, `-`, `@`, a tab or a carriage return is led by an apostrophe, every text cell is quoted and `-5` stays a number; `exportLimit: 0` is a 404; the in-memory grid exports what its filters leave                                                                                                                                                                                                                                                                                                                                 |
| grid | Selection for bulk actions                               | `bun run test` (react `grid-features.test.tsx`, `grid-actions.test.tsx`); `e2e/grid-features.spec.ts`                                                                                                    | one row, then `500 selected`, then `All 10 000+ rows that match are selected.` on a Region filter; the host reads `kind: "matching"` with the query `f.region=gauteng`, never ids; no request to `/api/orders` is sent while selecting; deselecting one row leaves 499 by id; a new sort and a switch to groups both empty the selection; `clearSelection()` clears it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| grid | Row open and row actions                                 | `bun run test`; `e2e/grid-features.spec.ts`                                                                                                                                                              | a click on the row's link and Enter on any cell open the row; the open target is never a host's own cell; the actions menu is a UI SDK menu with `role="menu"`, opens from its trigger and from Shift+F10 on a cell, runs an item by keyboard and by pointer, and Escape gives focus back to the trigger; arrow keys on a trigger or a handle do not move the cell focus                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| grid | Row reorder                                              | `bun run test` (core `reorder.test.ts`, postgres `reorder.test.ts`, react `grid-actions.test.tsx`, `grid-features.test.tsx`); `test:db` `db/reorder-db.test.ts`; `e2e/grid-features.spec.ts`             | on the tasks grid under Due the handle reads `Switch to manual order`; pressing it switches to `sort=rank.asc`, keeps that row in view with focus on its handle, and a drag then moves a row; under a group the handles are gone; in manual order Space, two arrows and Space move the first row to third and the # column reads 1, 2, 3, 4; Escape puts a picked-up row back; a drag moves a row under a Team filter; the order survives a re-sort and a switch back; one move writes one row (`placeBetween`, property-tested to stay strictly between and print back exactly); on a real table the migration adds the numeric column, numbers every row and builds `(place, id)`, refuses an integer column by name, and 70 moves into one gap spread the packed rows while a 7-row keyset walk still reads every row once in order; `POST /order` refuses a bad id or a row as its own neighbour before any SQL runs |
| grid | Cells and stored defs                                    | `bun run test` (react `grid-features.test.tsx`, core `stored-def.test.ts`); `e2e/grid-features.spec.ts`                                                                                                  | a `render: "badge"` field shows its label with its tone and a `render: "list"` field its first items; a link cell renders only a safe address; `normalizeStoredGridDef` round-trips a full def, refuses `table`, `__proto__`, an unknown key at every level and a field outside the host's list, and reports up to 50 problems                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| grid | Migration and gates                                      | `db:generate`, `db:check`, `db:migrate`; `bun run typecheck`, `lint`, `test`, `build`; `test:db`; `e2e`; `db:bench`, `db:bench:quick`                                                                    | the composite index is one more `CREATE INDEX CONCURRENTLY` in `0002_query_grid_orders.sql`, applied to Neon in 30 steps in 7.5 s (573 MB); 255 core, 158 postgres, 123 React and 8 demo tests pass; 107 database tests pass; 225 browser tests pass, 19 of them new; 239 of 239 benchmark queries and 45 of 45 quick cases pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| grid | The reviews                                              | two code reviews, a security review and a cleanup pass over the phase's commits                                                                                                                          | sixteen review findings fixed, among them a size probe that could read a trigram index, match any sized as the whole table under a second sort column, repeated order values, a cursor the server printed and then refused, an everything-matching selection that came back after a clear, and a selection that outlived its rows; six security hardening gaps closed (CSV quoting and option labels, an export opt-out, instants and cursors checked to what Postgres takes, JSON-only `POST` bodies, a field allow-list for stored defs); no injection or limit bypass found                                                                                                                                                                                                                                                                                                                                           |
| edit | Editing, phase 1                                         | `bun run test` (core `src/edit`, postgres `edit.test.ts`, react `src/edit` and both `entries.test.ts`); `test:db` `db/edit-db.test.ts`; `e2e/editing.spec.ts` on `/editing`; `bun run --filter demo lag` |

The rows marked next were observed on 2026-11-16 on the same Neon project, on the final code after the review passes. They are the gates of the operators, field types and scopes above, which are committed and not yet released. The rows marked grid were observed on 2026-11-17 on the same project, on the final code after the review passes: the grid features (sort columns, export, selection, row open and actions, reorder, cells and stored defs), committed and not yet released.

Not re-run for 0.4.0, because pushing, deploying and publishing are the owner's: the deployed demo at https://query-grid.vercel.app and the public repository do not show 0.4.0 until the branch is pushed.

## Licence

MIT. See [LICENSE](LICENSE).
