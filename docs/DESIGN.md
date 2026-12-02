# query-grid design

query-grid is a filter and data grid library for tables of any size. This document says how it is built, layer by layer. The README says how to use it.

## Principles

1. **Definition-driven.** The application declares each grid once and each package reads its own slice. A field def says nothing about filtering; which filters show is a layout choice.
2. **Index-driven.** A server grid always declares its indexes, and they are the one declaration of what it can filter and sort: the UI offers filters and sorts only on indexed fields. One switch on the def, `enforceIndexes`, default true, decides how far they reach:
   - **Enforced:** an operator is available only when an index of one of its `OPERATORS[op].indexTypes` types names the field, and a sort only on an index's sort columns. Match any, the search, grouping, Exact count, totals and facets are unavailable. The server refuses anything the declared indexes do not answer, with a reason code, before any SQL.
   - **Not enforced:** an indexed field offers every operator its filter type takes, negations included, and Match any, the search, grouping, Exact count, totals and facets are available, computed live. Nothing is checked against the indexes or refused for them.
   - **A client grid** (`createMemorySource`) declares no indexes: every field offers every operator and every sort, as if enforcement were off on every field.

   One derivation in core feeds the browser and the server for all three: the switch, and a client grid, change the input to the `OPERATORS` lookup, never whether it runs. The library does not predict whether a query is fast or verify the application's database; a database role `statement_timeout` is the application's optional backstop.

   A control the grid allows but the current query cannot use is **unavailable**: visible, disabled, with its reason, never hidden.

3. **One core, assembled per layout.** Composition, not a monolith: the filter bar, sidebar, chips, facets, count, totals and layouts are separate parts around one query state that none owns. `DataGrid` (rows and columns), `CardList` (cards fitted to the width) and `StatusBoard` (lanes with drag moves) share one query, its stores and the provider. No layout needs its own data layer: the board adds one query per lane (`getLaneQueries`) and hands moves to the source.
4. **Agent-friendly by design.** A def is plain data an agent can generate. The server checks every query it is sent against the def, so an agent's query is as safe as a person's. An unavailable control returns a reason code an agent can read.

## Packages and layers

Three npm packages, released together at one version. One query contract lives in core; the others import it and never copy it. The library has no domain names: the application passes its defs in.

| Package                         | Depends on          | Entry points                                          | Never imports                                  |
| ------------------------------- | ------------------- | ----------------------------------------------------- | ---------------------------------------------- |
| `@kikstart/query-grid`          | nothing             | `.`, `./http`, `./memory`, `./edit`                   | React, DOM globals, `pg`                       |
| `@kikstart/query-grid-react`    | core, React, UI SDK | `./components`, `.`, `./ui`, `./edit`, `./styles.css` | `pg`                                           |
| `@kikstart/query-grid-postgres` | core, `pg` (peer)   | `.`, `./pg`                                           | React; `pg` everywhere except the `./pg` entry |

| #   | Layer                | Package  | Answers                                          | Main files                                                                                                                               |
| --- | -------------------- | -------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Define               | core     | What is a grid, a filter and a query?            | `grid-def`, `operators`, `query-state`, `filter-values`, `date-presets`, `query-validate`, `query-url`, `problems`                       |
| 2   | Check                | core     | Does this grid's query fit its declared indexes? | `indexes`, `capabilities`, `query-actions`, `index-rules`, `scope`, `literal-filters`, `reorder`                                         |
| 3   | Execute: data source | core     | Where do rows come from?                         | `data-source`, `limits`, `http-source`, `memory-source`                                                                                  |
| 3   | Execute: store       | core     | What is loaded now?                              | `store`, `query-store`, `query-resource`, `row-store`, `groups`, `board`, `summary-stores`, `label-store`, `limits-store`, `saved-views` |
| 4   | React                | react    | How does the user see, press and reach the URL?  | `react/query-grid-provider`, `query-grid-hooks`, `url-sync`, `components/*` (base), `ui/*` (bound)                                       |
| 5   | Postgres             | postgres | How is a query checked and answered in Postgres? | `index-defs`, `sql-builder`, `query-runner`, `grid-handler`, `pg`                                                                        |

## 1. Define

The vocabulary every other layer speaks: plain data and types, no I/O.

- **The def.** `BaseGridDef` holds `id`, `fields`, `defaultSort` and the grid-wide choices `enforceIndexes`, `laneField`, `totalFields`, `searchFields`, `reorderField` and `key`. A field is its `key`, `label` and `type` (`id`, `text`, `enum`, `integer`, `decimal`, `money`, `boolean`, `date`, `datetime`, `array`), value hints (`nullable`, `options`, `lookup`, `maxValues`, `currency`) and display hints. Each package adds a layer under its own name:

  | Type              | Package  | Adds                                                                       |
  | ----------------- | -------- | -------------------------------------------------------------------------- |
  | `BaseGridDef`     | core     | the def above                                                              |
  | `IndexedGridDef`  | core     | `indexes`                                                                  |
  | `PostgresGridDef` | Postgres | `table` and the limits `pageLimit`, `countCap`, `exportLimit`, `editLimit` |

- **Indexes.** An `IndexDef` is a btree `{ filter, sort }` (the filter columns, the sort columns, then the key), a trigram `{ text }` or a GIN `{ array }`. A sort index with several `sort` columns declares that composite order, one direction throughout. `reorderField` implies `{ filter: [], sort: [column] }`, and with a `laneField` also `{ filter: [laneField], sort: [column] }` (`listGridIndexes`). A field any index names, in any position, is indexed.
- **Key and manual order.** `key` names the row's identity (`id` by default): ids, selection, moves, the tie-break sort and the cursor read it. `reorderField` is a hidden decimal column, never a field: it sorts, pages and reorders.
- **One operator table.** `OPERATORS` gives each operator its value (`one`, `pair`, `list`, `preset`, `none`), the filter types it applies to and the index types that answer it. It is also the audit of which index answers which operator:

  | Op                                                     | Filter types                  | Answered by                                           |
  | ------------------------------------------------------ | ----------------------------- | ----------------------------------------------------- |
  | `equals`                                               | text, number, date            | a btree filter column, or a sort index's first column |
  | `contains`, `starts_with`, `ends_with`                 | text                          | a trigram `{ text }` index                            |
  | `greater_*`, `less_*`, `between`                       | number, date                  | a sort index's first column                           |
  | `in_period`                                            | date                          | a sort index's first column                           |
  | `any_of`                                               | choice, array                 | a btree filter column, or a GIN `{ array }` index     |
  | `all_of`                                               | array                         | a GIN `{ array }` index                               |
  | `blank`                                                | any nullable field            | a btree filter column                                 |
  | `not_blank`                                            | any nullable field but a list | a btree filter column                                 |
  | `not_equals`, `not_contains`, `not_between`, `none_of` | as their positives            | nothing: unavailable while indexes are enforced       |

  A field's filter type follows from its def; `blank` and `not_blank` need `nullable`. Filters, the URL, the menus, the labels, the SQL and the lookup all key off it.

- **The query.** `QueryState` is `filters`, `combine` (`and`, or `or` for Match any), `search`, `sort` (1 to 3 columns), `group` (0 to 2 fields) and a keyset `cursor`. A `Filter` is `{ field, op, … }` with one variant per value; values travel as strings and `null` in a list means blank. A negation keeps a blank cell unless blank is listed.
- **Values.** `filter-values` turns comparisons into one bounds model (a day on a datetime is the whole day), tests rows in memory, and turns browser-only intent into literal filters: `in_period` into a `between` on the viewer's calendar, `none_of` over fixed values into `any_of` of the rest.
- **Validation.** `validateFilterOps` checks each filter's operator against its field's filter type (`invalid_op`) and refuses a browser-only operator by name (`literal_required`); `validateQueryValues` checks shape and values against the def. Both return a `Problem` code, never English, and both sides run them: the server refuses, the browser falls back to the default query.
- **The URL codec.** `encodeQuery` and `decodeQuery` are the only codec: page URL, request and server all use it. Filters are `f.<field>.<op>=<value>` (repeated per list value, `_empty` for blank, `min..max` for a pair), then `match=any`, `q`, `sort`, `group` and `cursor`; defaults are left out. Decoding is forgiving and validation decides. The React package adds `view` and `edit` beside them in the page URL.

## 2. Check

Decides, from the def alone, whether a grid's query fits its declared indexes, and so what each control is now. The browser and the server run the same functions, so the UI never offers what the server would refuse.

- **Indexed fields.** The one input to the lookup (`IndexLookup`). From the declared indexes: the indexed fields (any field an index names), and which of them each index type answers. Enforced, that is the indexes as declared. Not enforced, every indexed field takes every index type, every negation and any order, and Match any, the search, grouping and the summaries run. A client grid treats every field as indexed the same way. Nothing else reads the indexes.
- **Allowed.** What an indexed field can express at all: every operator its filter type takes except the browser-only ones (`in_period`, and `none_of` on fixed values), which `withLiteralFilters` adds back; every non-null, non-list indexed column as a sort (any column on a client grid), and the same as a then-by except `reorderField` and, on a server grid, the key; every indexed choice or text field as a group, except a list and an `id` with no `lookup`; and the search when `searchFields` is set.
- **The lookup.** `isOpIndexed` answers per field and operator: does an index of one of `OPERATORS[op].indexTypes` types name the field? It is a lookup, never a prediction, and it is per field and operator, not per combination: a filter answered by one index and a sort answered by another are both available. Enforced, a column sorts when it is a sort index's first column, and a then-by follows a declared composite order, all one way.
- **Runnable.** `isQueryRunnable` is the one yes or no: the query is allowed and its indexes answer it. `validateQueryIndexes` returns the first reason it does not as a code with params: `unindexed_query` for anything outside what is allowed (a field no index names among it), then `combine_unindexed`, `search_unindexed`, `group_unindexed`, `filter_unindexed`, and `sort_unindexed` or `then_by_unindexed`. `validateSummary` answers the same for an exact count, the totals and the facets (`count_unindexed`, `totals_unindexed`, `facets_unindexed`).
- **Capabilities.** `DataSourceCapabilities` is the allowed lists, `holdsAllRows`, `enforcesIndexes`, `combineOr`, `sortOrders` and `canRun`, built by `listGridCapabilities` from the index lookup. `combineOr` says whether the Match any control exists at all: always true from the def, false under `withScope`; whether it is available now is availability's to say.
- **Availability.** A pure function of the def, the capabilities and the query. `applyAction` changes the query and refuses a result the capabilities cannot run. `listAvailability` says which allowed controls are available next, plus `exactCount`, `totals` and `facets`; `explainUnavailable` gives the reason as a code, its field and its operator: `sort_limit` when the sort is full, otherwise a `*_unindexed` code while indexes are enforced and `unavailable` when they are not.
- **Index rules.** `validateIndexDefs` checks an index set. `validateDefaultSort` checks that the default order runs one way over known columns: while indexes are enforced, from an index with no filter; not enforced, over columns an index declares.
- **Wrappers.** `withScope` ANDs fixed filters into every read without touching the query, URL or chips, withdraws Match any, drops the scoped fields from the filters and groups it allows, and refuses a query that filters one. `withLiteralFilters` turns `in_period` and `none_of` into literal filters so the server never sees them; because the result is an index-answerable filter, both work while indexes are enforced. Both go through `mapSourceQueries`, which names every query-taking member once.
- **Manual order.** The reorder model decides when the order handle drags, switches to manual order or is unavailable, and places a row halfway between its neighbours (`placeBetween`): at an end, the next whole number past its neighbour; null when no value fits between them, so the rows around it are spread.

## 3. Execute

### Data source

The one interface between the grid and its data. The stores and the React adapter talk only to a `DataSource`.

- **The interface.** A `DataSource` is its `capabilities` plus one async function per read (page, count, totals, facets, options, groups, limits, export, transitions) and per write (`changeLane`, `reorderRow`, `saveEdits`), and `matchesRow`, which tests one row against a query in the browser. Every read takes an `AbortSignal`.
- **Results.** A count is `capped` (up to `countCap`, shown as "10,000+") or `exact`; a total is available or unavailable with a code; groups carry `truncated`, and a header may hold `children`.
- **Two implementations.** `createHttpSource` (`./http`) calls the server's handler and builds its capabilities from the def, so it allows exactly what the server accepts. `createMemorySource` (`./memory`) runs the same contract over an array, treating every field as indexed, as if enforcement were off. Both are wrapped by `withLiteralFilters`.
- **Limits.** `pageLimit`, `countCap`, `exportLimit` and `editLimit` are set per grid on `PostgresGridDef`, each with a default (`DEFAULT_LIMITS`). The browser reads them from `/limits`, which also names the editable fields, and uses `DEFAULT_LIMITS` until it answers; a memory source, with no server, uses `DEFAULT_LIMITS` and its `editLimit` option.

### Store

Where a query becomes live data. Stores are plain objects outside React, so the core works in any framework, with one-way flow: action → store → derived stores → view, and store → URL. A navigation (Back, Forward, a link, a pasted URL) comes in as an action like any other, and nothing writes back. The flow is drawn at [Query-grid data flow](https://claude.ai/artifact/Dvtv8drkrQ2iNZbm4AEhNN).

```mermaid
flowchart TB
  subgraph react["React · @kikstart/query-grid-react"]
    ui["Bound UI<br/>./ui components"] --> hooks["Read hooks<br/>useStoreValue"]
    provider["Provider<br/>builds the query, row, summary,<br/>label and limits stores once"]
    bound["Bound DataGrid · StatusBoard<br/>build GroupStore · BoardStore"]
    url["UrlSync<br/>writes the URL · reads navigations"]
  end
  subgraph core["Core · @kikstart/query-grid"]
    query["QueryStore<br/>query · view · history"]
    rows["RowStore<br/>pages rows"]
    summaries["Count · Total · Facet<br/>QueryResource"]
    label["LabelStore<br/>id → label"]
    limits["LimitsStore<br/>source only"]
    groups["GroupStore<br/>query snapshot"]
    board["BoardStore<br/>lane rows · lane counts"]
    query --> rows & summaries & label
    groups --> groupRows["a RowStore per open group"]
    board --> laneRows["a RowStore and a count per lane"]
  end
  subgraph data["Data"]
    source["DataSource<br/>scope · literals"] --> transport["HTTP or memory source"] --> handler["createGridHandler"] --> pg["Postgres"]
  end
  hooks --> query
  provider -- "dispatch(action)" --> query
  bound --> groups & board
  query --> url
  url -- "navigation: replace" --> query
  core --> source
```

- **One primitive.** `createStore` is a value, `get`, `set` and `subscribe` over one emitter, the exact shape `useSyncExternalStore` takes.
- **The query store.** `QueryStore` holds the query, the view (`grid`, `list`, `board`), Edit mode and how the last change writes history, and nothing loaded. It applies actions against the source's capabilities and normalizes any query it is given: one the source cannot run falls back to the default. A filter, sort, view or reset pushes a history entry; the search replaces. While Edit mode is on it refuses every action and view change; only `replace`, which a navigation uses, still lands.
- **Followers.** Everything else follows the query store and aborts the request it replaces:
  - `RowStore` loads keyset pages for the grid and card list.
  - `GroupStore` loads group headers, one or two levels, and a row store per open leaf.
  - `BoardStore` loads a row store and a count per lane, in manual order when the lane queries can run so, and hands moves to the source. A lane count is exact with indexes not enforced and capped while they are.
  - Count, totals and facets are one type of resource (`createQueryResource`) that starts on its first subscriber. While indexes are enforced, totals answer unavailable, facets answer nothing and Exact count asks for nothing, without a request.
  - `LimitsStore` and `LabelStore` hold limits and lookup labels.
- **Saved views.** A saved view is a name, a query string and column state. Applying one replaces the query store with a push, decoded like a URL.
- **Derived data.** Chips (`listFilterChips`), CSV export (`encodeCsv`), formatting and averages are pure functions over the query and results.

## 4. React

### Provider

- **The provider.** `QueryGridProvider` takes the def, the source and optional `scope`, `pageSize`, `urlPrefix`, `columnPersistence` and `viewPersistence`. It builds the query, row, count, total, facet, label and limits stores and the column, view and selection state once, and puts them in context as `state`, `actions` and `meta`. The bound `DataGrid` builds its `GroupStore`, and the bound `StatusBoard` its `BoardStore`, while mounted. `StaticQueryGridProvider` takes a `queryString` instead of a URL adapter.
- **Hooks.** Each state hook (`useQueryState`, `useRowsState`, `useCountState`, `useColumns`, …) reads one store through `useSyncExternalStore`, never a mutable object in render. `useCapabilities` reads the source's fixed capabilities, and `useAvailability` derives from them and the query, cached per query.
- **URL sync.** The query lives in the URL through nuqs, a peer dependency. A grid owns only its own keys (`listQueryKeys`); `urlPrefix` namespaces two grids on a page. `createUrlSync` is one-way: the store is the only writer, writing a change once with its push or replace, and a URL value nuqs reports enters only as a `replace`, from a layout effect, when it matches `location.search` for the grid's keys. That skips nuqs's torn commit on Back, and our own write's echo already matches the store, so nothing is ever written back. A URL the def cannot hold seeds the store and is left as it is. `StaticQueryGridProvider` follows its `queryString` the same way, with a writer that does nothing.
- **Persistence.** Column state and saved views persist through `ColumnPersistence` and `ViewPersistence`, which the application may supply; the default is local storage keyed by the def's `id`.

### Components

Built entirely on UI SDK components and behaviours: no hand-written primitives, no native `<select>` or date input, no table library.

- **Base and bound.** A base component (`./components`) takes props and calls back; it knows no query, source, index or URL. A bound wrapper (`./ui`) of the same name reads the provider and renders it.
- **Unavailable controls.** A control carries `disabled` and a `reason`. A select or input with a reason stays focusable as read-only and carries the reason as its description, so the keyboard reaches it and a screen reader reads why. A disabled option writes its reason in the item, the Match any toggle describes its items, and Exact count stays focusable while disabled.
- **Filters.** `FieldFilter` is one control per field: an operator select, then a value editor picked by the operator's value. `FilterBar` and `FilterSidebar` take `fields` as the initial layout; Add filter adds or removes controls as layout state. `CombineToggle`, `GroupControl`, chips and `FacetPanel` sit beside them.
- **The grid.** `DataGrid` is a compound (`Root`, `Toolbar`, `Status`, `ColumnsMenu`, `Selection`, `Body`, `Totals`) over one virtual list, with sort headers, cell tooltips, selection, row open and actions, manual-order handles, row numbers, two group levels and a totals footer. Cells render as plain elements under a row part. A cell of the application's comes from the `cells` prop (`GridCells`, field key to `(value, row) => ReactNode`) on the bound `DataGrid`, `CardList` and `EditableDataGrid`, never from the def, so a def is plain data the server imports too.
- **The other layouts.** `CardList` fits one to four cards per row. `StatusBoard` holds lanes with drag and keyboard moves, within and across lanes, and a count per lane ("10,000+" when capped).
- **Words and look.** Every sentence comes from `messages.tsx` through `useMessages()`; plurals use `Intl`. `styles.css` styles only `qg-` elements from the `--ui-*` tokens.

## 5. Postgres

The server adapter: checks a query against the def and answers it in Postgres.

- **Def validation.** `validateGridDef` checks a def against Postgres's rules: the key, the search fields, the indexes, the default order, the reorder column, the lane field, the totals, the currencies and the limits.
- **Refuse first.** `assertDeclared` refuses before any SQL exists: an operator outside the field's filter type, a browser-only operator, a value outside its type, too many values or filters, a bad cursor, and anything `validateQueryIndexes` names: a field no index names, and while indexes are enforced anything they do not answer.
- **SQL.** One value is `= $n`, several `= ANY($n)`; SQL is never built from a value. Paging is keyset on the sort and the key, mixed directions included. The search is an `ILIKE` over `searchFields`, in the grid's order. With indexes not enforced, an Exact count is a `count(*)`, totals one `sum` per total field, facets one `GROUP BY` per field with options under the other filters, and groups one `GROUP BY` of one or both levels. While they are enforced, Match any, the search, Exact count, facets and groups are refused (`combine_unindexed`, `search_unindexed`, `count_unindexed`, `facets_unindexed`, `group_unindexed`) and totals answer unavailable (`totals_unindexed`).
- **The executor.** The application passes a function that runs SQL: `(sql, signal?) => rows`. `createPgExecutor(pool)` in `./pg` is that function over a `pg` pool: each statement is marked, and an aborted request cancels exactly its own statement.
- **The handler.** `createGridHandler({ def, execute, … })` takes a fetch-standard `Request` and returns a `Response`. The routes share their names with `createHttpSource` through `./http`:

  | Route              | Answers                                              | Needs                                   |
  | ------------------ | ---------------------------------------------------- | --------------------------------------- |
  | `GET /`            | a keyset page                                        | built in                                |
  | `GET /count`       | the capped count, or exact with `exact=1`            | built in                                |
  | `GET /total`       | one result per total field                           | built in                                |
  | `GET /facets`      | counts and sums per value of each field with options | built in                                |
  | `GET /groups`      | group headers, with `children` for the second level  | built in                                |
  | `GET /limits`      | the def's limits and the editable fields             | built in                                |
  | `GET /export`      | the filtered result as streamed CSV                  | built in; a 404 when `exportLimit` is 0 |
  | `GET /options`     | values and labels for a lookup field                 | the `options` hook                      |
  | `GET /transitions` | the allowed lane moves                               | the `moves.transitions` callback        |
  | `POST /lane`       | moves a row to another lane                          | the `moves.change` callback             |
  | `POST /order`      | moves a row in manual order, optionally into a lane  | `reorderField` and `moves.reorder`      |
  | `POST /edit`       | writes a set of cell edits, all or none              | the `edit` option                       |

- **Moves are the application's.** The library writes no move SQL. `POST /order` checks the body (the row, its neighbours, a lane among the field's values), calls `moves.change` first when the lane changes, then `moves.reorder` with the move; no changed row is a 409 `move_conflict`.
- **Errors.** An error body is `{ error, message, code, params }`. A refusal is a 400 with its code, a refused transition or a `move_conflict` a 409, an omitted hook or an unknown route a 404, the wrong method a 405, an aborted request a 499, and anything else a 500 with no detail. Every response the client receives is `no-store` with `server-timing`, and every read runs under `request.signal`.

## Editing

Editing is secondary to querying and lives behind `./edit` entry points; `EDITING.md` holds the behaviour and the plan. A test in core and one in React assert that no read entry point reaches an edit module.

- **Drafts.** `createDraftStore` (core `./edit`) keeps drafts by row and field with the value each one expects the cell to hold (`expected`), an undo history, and the invalid, refused and conflicting cells. The row store is untouched until a save succeeds, then the session patches the written rows in one batch (`patchRows`) and drops those the query no longer matches.
- **One check.** `validateCellValue` checks a value against its field. The browser runs it when an edit ends, and the memory source and the handler run it before writing. `parseCellText` and `formatCellText` turn typed text into a value and back, strictly.
- **Saving.** `saveEdits(edits)` sends `{ id, field, value, expected }` cells and answers `{ saved: true, rows }` (the written rows, read as the page reads them) or `{ saved: false, failures }`. Nothing is written when anything fails.
- **The server.** `POST /edit` exists only with the handler's `edit` option (`fields`, an optional `authorize`). Every cell is checked against the def and the editable fields before any SQL; the key and the manual-order field are never editable, and the lane field only along the board's transitions and only when the handler also has `moves` and `authorize` is set. One statement locks the rows in key order, compares each expected value and updates only when all match. It touches at most the def's `editLimit` cells.
- **Edit mode.** It is on the query store and in the URL (`edit=1`), only on the grid view and never while the query is grouped. While it is on, the store refuses query and view changes, and every query control (filters, chips, facets, sort, search, Match any, grouping, the view switch, saved views) is unavailable with the `edit_mode` reason (`lockAvailability`). A navigation is the only thing that moves the query: one that leaves Edit mode or changes the query discards the drafts and the grid shows how many. Closing the tab with drafts gets the browser's warning, and a link to another page asks first.
- **Ownership.** `EditableDataGrid` (React `./edit`) owns Edit mode: it fetches the session chunk once, creates the session and hands it down to the edit bar, the prompt and the grid through `GridEditContext`, and it shows the discarded notice after a navigation out.
- **The session.** Plain TypeScript, one file per job under `edit/session`; the React files there only draw it.

## Cross-cutting

- **Localization.** Core and the server emit codes and params; the React package turns them into sentences from one messages object. The locale and the currency are the application's, passed with any message overrides through `QueryGridMessagesProvider`. Right to left works: logical properties, `insetInlineStart`, and every message, count and value inside `<bdi>`.
- **Theming.** The library reads the application's `--ui-*` tokens and defines none.
- **Scale.** While indexes are enforced, every request is one statement the declared indexes answer: an indexed page, a capped count bounded by `countCap`, an export refused past `exportLimit`. Not enforced, exact counts, totals, facets and groups cost what the database charges for them; the application turns enforcement off for tables where that is acceptable, and may set a role `statement_timeout` as a backstop. A reorder writes the rows the application's callback writes.
- **Invariants the tests hold.** Core imports no React, UI SDK, `pg` or DOM global. The Postgres package imports no React, and only `./pg` imports `pg`. No base component imports a provider hook or holds English. A query encoded by core decodes on the server into the same SQL parameters. While indexes are enforced, availability matches `OPERATORS` for every operator and index type, and the server refuses each unanswered case before any SQL.

## Deferred

- **Out of scope by choice:** page numbers (keyset scrolling stays), Excel and PDF export, row forms and dialogs (`onRowOpen` and `rowActions` are the seam), permissions (the handler's hooks enforce them), translations beyond English, schema tooling and database performance checks.
- **While indexes are enforced:** grouping (unavailable today), a smarter Match any (an OR whose every term an index answers) and a search over trigram-indexed fields.
- **The aggregate table:** trigger-maintained counts and sums for exact facets and groups at any size are archived in [future/AGGREGATES.md](future/AGGREGATES.md); bringing them back means re-wiring to this model.
- **Grouping and reorder:** three or more group levels, reorder inside a group, and select-everything in a grouped grid.
- **Export:** the selected ids alone, groups as groups, and above `exportLimit` as a background job.
- **Editing:** the editors beyond text, copy in Edit mode, cut and paste, range edits, adding or deleting rows, and editing in the card list or lanes (see `EDITING.md`).
- **Elsewhere:** full-text or vector search, case-insensitive equality, a scope the handler enforces, `createGridHandler` in core, and mixed currencies in one field.
