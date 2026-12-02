# @kikstart/filter-grid

The core of [filter-grid](https://github.com/Kikstartai/query-grid): a composable filter and data grid for tables of any size, where a grid's declared indexes decide what it can filter and sort. This package is the query contract and the state around it. It has no dependencies and imports no React, no DOM global and no `pg`.

```bash
npm install @kikstart/filter-grid
```

| Entry point                    | Holds                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@kikstart/filter-grid`        | Field and query types, `OPERATORS`, `DataSourceCapabilities`, indexes and the index lookup (`listGridCapabilities`, `isOpIndexed`, `isQueryRunnable`, `validateQueryIndexes`), the URL codec, validation, date presets, actions and availability, the stores: query, row, group and board, chips, formatting, `Limits`, problem codes, the wire result types |
| `@kikstart/filter-grid/http`   | `createHttpSource`, and the protocol it shares with `createGridHandler`: the route names, the query parameters and the error and move bodies                                                                                                                                                                                                                 |
| `@kikstart/filter-grid/memory` | `createMemorySource` and `memoryCapabilities`, for rows already in the browser                                                                                                                                                                                                                                                                               |
| `@kikstart/filter-grid/edit`   | `validateCellValue`, `parseCellText`, `formatCellText` and `createDraftStore`, for editing cells as drafts                                                                                                                                                                                                                                                   |

Declare the fields once, then hold a query and follow its rows:

```ts
import {
  createRowStore,
  createQueryStore,
  defaultQuery,
  type IndexedGridDef,
} from "@kikstart/filter-grid";
import { createHttpSource } from "@kikstart/filter-grid/http";

const ORDERS: IndexedGridDef = {
  id: "orders",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "created_at", label: "Created", type: "datetime" },
    { key: "status", label: "Status", type: "enum", options: STATUSES },
  ],
  indexes: [
    { filter: [], sort: ["created_at"] },
    { filter: ["status"], sort: ["created_at"] },
  ],
};

const source = createHttpSource(ORDERS, "/api/orders");
const store = createQueryStore(
  ORDERS,
  source.capabilities,
  defaultQuery(ORDERS),
);
const rows = createRowStore(store, source, 100);

store.dispatch({
  type: "setFilter",
  filter: { field: "status", op: "any_of", values: ["open", "paid"] },
});
```

- **One query contract.** `encodeQuery` and `decodeQuery` are the only codec: the page URL, the request to the server and the server's parser all use them, and `validateQueryValues` checks a query on both sides.
- **Index-driven.** A server grid always declares its indexes, and only a field an index names, in any position, gets a filter or a sort. `enforceIndexes` on `BaseGridDef`, default true, decides how far they reach. Enforced, an operator or sort is available only when a declared index answers it; Match any, the search, grouping, Exact count, totals and facets are unavailable, and the count is capped. Not enforced, an indexed field takes every operator of its filter type, negations included, and the rest is available and computed live. A client grid declares no indexes and treats every field as indexed, as if enforcement were off. One derivation feeds the browser and the server for all three; `isIndexEnforced(def)` reads the setting.
- **One operator table.** A filter is `{ field, op, … }` in `QueryState.filters`, and `op` is a key of `OPERATORS`: `equals`, `not_equals`, `contains`, `not_contains`, `starts_with`, `ends_with`, `greater_than`, `greater_or_equal`, `less_than`, `less_or_equal`, `between`, `not_between`, `in_period`, `any_of`, `none_of`, `all_of`, `blank`, `not_blank`. Each has a value, the filter types it applies to and the index types that answer it; `listFieldOps(field)` gives what a field can take.
- **Indexes.** An `IndexDef` is a btree `{ filter, sort }`, a trigram `{ text }` or a GIN `{ array }`. `isOpIndexed(def, field, op)` is the lookup, over the indexed fields the setting yields; enforced, a btree `filter` column answers `equals`, `any_of`, `blank` and `not_blank`; a sort index's first column answers `equals` and the ranges, `in_period` included; `{ text }` answers `contains`, `starts_with` and `ends_with`; `{ array }` answers `any_of` and `all_of`; a negation nothing. It is per field and operator, not per combination. Enforced, a column sorts when it is a sort index's first column, and a then-by follows a declared composite order. `isQueryRunnable` is the yes or no and `validateQueryIndexes` the first reason a query is refused, as a code: `unindexed_query` for a field no index names, then the `*_unindexed` codes.
- **Capabilities.** `listGridCapabilities(def)` turns the def into the `DataSourceCapabilities` the client reads, so the controls and the server cannot disagree; `createHttpSource(def, basePath)` calls it. `enforcesIndexes` says whether the source holds to its indexes; a client grid (`holdsAllRows`) treats every field as indexed.
- **Defs are layers.** `BaseGridDef` and `BaseFieldDef` are what core reads, and `IndexedGridDef` adds `indexes`. The React package adds `cell` (`GridDef`, `FieldDef`) and the Postgres package adds `table` and the limits (`PostgresGridDef`), so the application writes one object per grid and each package reads its slice.
- **Allowed filters come from the data.** A field def carries no operators. `capabilities.filterOps` names, per field, the operators the grid allows.
- **Availability.** `listAvailability(def, query, capabilities)` says, per field and operator, which filters are available from here, and which sorts, then-by columns, groups, Match any, search, Exact count, totals and facets, with the reason as a code for each unavailable one. `applyAction(def, query, action, capabilities)` applies an action only when the result is a query the source can run.
- **Intent.** `in_period` and `none_of` on a field with a fixed list of values are intent: the query and the URL keep them, and `toLiteralQuery` turns them into `between` and `any_of` the rest when the query runs. `withLiteralFilters` does that around any data source, and both built-in sources are wrapped; a server refuses both as `literal_required`.
- **The URL.** `f.<field>.<op>=<value>`, repeated per list value, `_empty` for blank in a list, `min..max` for a pair. `convertFilter` keeps what it can of a value when a control changes operator, and `toFilterBounds` reads a comparison as bounds (a day on a datetime is the whole day).
- **Field types.** `id`, `text`, `enum`, `integer`, `decimal`, `money`, `boolean`, `date`, `datetime` and `array`. A row value is a `GridValue`.
- **Scopes.** `withScope(source, scope)` ANDs a `QueryScope` into every read of a data source and keeps it out of the query, the URL and the chips.
- **Grouping.** `query.group` names one or two fields. `createGroupStore(def, source, query)` loads the group headers, then one keyset row store per group a reader opens; a collapsed group loads nothing.
- **Sort columns.** `QueryState.sort` is up to three columns. `capabilities.thenByFields` and `sortOrders` say what a further column may be, `Availability.thenBy` what may be added now, and `sortRows` orders rows in memory the same way.
- **Export.** `source.fetchExport(query, { columns })` returns the whole filtered result as CSV. `encodeCsv`, `formatExportValue` and `listExportFields` are its pieces, and a text cell that starts like a formula is neutralised.
- **Reorder.** A def with a `reorderField` has a manual order, the sort by that hidden decimal column ascending. `resolveReorderState` says whether it is ready, a switch away or unavailable, `placeBetween` gives the halfway value, `resolveRowMove` turns two orders into one move and `source.reorderRow(move)` saves it.
- **Limits.** `Limits` (`pageLimit`, `countCap`, `exportLimit`, `editLimit`) with `DEFAULT_LIMITS` and `resolveLimits`. A server sets them per grid; the browser holds no copy and reads them through `source.fetchLimits`.
- **Stores.** `createQueryStore` holds the query, the layout and history, and `dispatch(action)` applies an action against the source's capabilities. `createRowStore` and the count, total, facet, label and limits stores are plain objects with `subscribe` and `getState` (the query store reads through `getQuery` and `getLayout`), ready for `useSyncExternalStore` or any other reader. `createBoardStore(def, source, getLaneQueries(…))` is the status board's model: one row store and one count per lane, the transitions loaded once per source, and `move`.
- **Data sources.** `DataSource` is the contract; `createHttpSource` talks to a server that runs [`@kikstart/filter-grid-postgres`](https://www.npmjs.com/package/@kikstart/filter-grid-postgres), and `createMemorySource` answers from an array.
- **Codes, never sentences.** Problems and reasons are codes with params; the words are the UI's, in [`@kikstart/filter-grid-react`](https://www.npmjs.com/package/@kikstart/filter-grid-react).

The full documentation and the design are in the [repository README](https://github.com/Kikstartai/query-grid#readme). The three packages, `@kikstart/filter-grid`, `@kikstart/filter-grid-react` and `@kikstart/filter-grid-postgres`, are released together at the same version.

MIT licensed.
