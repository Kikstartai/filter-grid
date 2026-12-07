# filter-grid design

filter-grid composes a data grid, its filters and three layouts (table, list, board) around one observable query store. It does not own data access: the application gives it rows, or functions that fetch them. This document says how it is built, layer by layer. The README says how to use it.

## Principles

1. **Composition, not a monolith.** The filter bar, sidebar, phone drawer, chips, facets, count, totals and the three layouts are separate parts around one query state that none owns. `DataGrid` (the table), `CardList` (the list) and `StatusBoard` (the board) share one query, its stores and the provider. No layout needs its own data layer: the board adds one rows query per lane (`getLaneQueries`) and one count grouped by the lane field for all of them, and hands moves to the application.
2. **Agent-friendly by design.** Field, filter and sort defs are plain data an agent can generate. A refusal from the application is a code with params, and the user reads it as a sentence from core's `./messages`.
3. **The application owns its data.** It passes rows for a client grid, or functions for a server grid. What runs, how it is checked and how fast it is are its concern; the library never predicts or refuses a query on the application's behalf.

## Rules

1. **Core decides every rule, once.** What a filter means, order, blanks, time, limits, what may be edited or moved and which filters are offered are decided in core. The sources and the React package only carry them out; a rule stated in two places is a bug.
2. **Every source gives the same answer.** Memory, SQL and PostgREST answer every query and refusal alike. A difference between sources is a bug, never a documented choice; the conformance cases hold it.
3. **One user action, a fixed few requests.** A click, a filter change or opening the page sends a fixed, small number of requests, never one per row, group, lane or selected value. If a backend cannot answer in one request, the design changes.

## What the grid owns

Three owners, and the grid is the smallest of them.

- **UI SDK owns the browser mechanics.** `createVirtualizer` keeps only the visible rows in the DOM, for the table, the list and each lane. `createGridFocus`, `createCellRange` and `createSelection` give the table its cell keyboard, ranges and selection. `createRovingFocus` moves focus in the header, the row picker and the board, `createReorder` drags columns and rows, `createTransfer` moves cards between lanes, and `createInlineEdit` edits a cell. Each behaviour in core's `./ui` composes them with `definePrimitive`, and the React components under `ui/` drive those behaviours.
- **The grid owns the query and the browser's half of loading.** One query model (filters, sort, search, grouping) in core, the stores that follow it, three layouts over it, and Edit mode. Of loading it keeps only what a browser must: which page to ask for next (`pageSize`), the rows it already has, and when they are stale.
- **The application owns the data.** Storage, indexes, caching, limits and timeouts sit behind its `GridFunctions`, or in the array it passes.

The grid never takes on a row model, a block cache or more rows than the user can reach: a user sees a screen of rows, and filters, search and sort find the right ones. Pivoting and tree data are out of scope.

## Packages and layers

Four npm packages, released together at one version. One query contract lives in core; the other packages import it and never copy it. The library has no domain names: the application passes its defs in.

| Package                           | Depends on                             | Entry points                                                     | Never imports                                |
| --------------------------------- | -------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------- |
| `@kikstart/filter-grid`           | `intl-messageformat`; UI SDK, optional | `.`, `./memory`, `./edit`, `./conformance`, `./messages`, `./ui` | React, `pg`                                  |
| `@kikstart/filter-grid-react`     | core, React, UI SDK                    | `.`, `./ui`, `./edit`, `./styles.css`                            | `pg`                                         |
| `@kikstart/filter-grid-sql`       | core                                   | `.`                                                              | React, DOM globals, `pg`                     |
| `@kikstart/filter-grid-postgrest` | core                                   | `.`                                                              | React, DOM globals, `pg`, a PostgREST client |

| #   | Layer       | Package | Answers                                                             | Main files                                                                                                                                                   |
| --- | ----------- | ------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Define      | core    | What is a grid, a filter and a query?                               | `grid-def`, `operators`, `query-state`, `filter-values`, `date-presets`, `query-validate`, `query-url`, `problems`                                           |
| 2   | Act         | core    | What may the query become next?                                     | `capabilities`, `query-actions`, `scope`, `literal-filters`, `reorder`                                                                                       |
| 3   | Data source | core    | Where do rows come from?                                            | `data-source` (`GridFunctions`, `createGridSource`), `memory-source`, `paging`                                                                               |
| 3   | Store       | core    | What is loaded now?                                                 | `store`, `query-store`, `query-resource`, `row-store`, `groups`, `board`, `summary-stores`, `label-store`, `saved-views`, `saved-view-store`, `column-state` |
| 3   | URL         | core    | How does the query reach the address bar?                           | `url-state`, `url-sync`, `browser-url`, wired by the provider alone                                                                                          |
| 3   | Behaviour   | core    | How do the grid, the board and the editor answer keys and pointers? | `./ui`: `grid-primitive`, `board-primitive`, `row-picker`, `row-rail`, `cell-editor`, `edit-keys`, `sheet-link`, `text-editing`, all on `@ui-sdk/core`       |
| 4   | React       | react   | How does the user see and press it?                                 | `provider/filter-grid-provider`, `filter-grid-hooks`, `ui/*` (the components, each reading the provider)                                                     |

## 1. Define

The vocabulary every other layer speaks: plain data and types, no I/O.

- **The def.** `BaseGridDef` holds `id`, `fields`, `defaultSort` and the grid-wide choices `laneField`, `totalFields`, `searchFields` (each a `text`, `enum`, `integer`, `decimal` or `money` field, or each source refuses the def when it is made, by `validateGridDef`, with `invalid_search_field`), `reorderField` and `key`. A field is its `key` (one lowercase name of at most 59 characters, `FIELD_KEY`, or `validateGridDef` refuses the def with `invalid_field_key`), `label` and `type` (`id`, `text`, `enum`, `integer`, `decimal`, `money`, `boolean`, `date`, `datetime`, `array`), value hints (`nullable`, `options`, `lookup`, `maxValues`, `currency`), display hints, and `sortable` (default false), which makes the field a sort choice and puts sort in its column's header menu. The def's `filters` (`FilterEntry[]`) is the one place a field becomes filterable.
- **Key and manual order.** `key` names the row's identity (`id` by default): ids, selection, moves and the tie-break sort read it. `reorderField` is a hidden decimal column, never a field: it sorts, pages and reorders.
- **Two operator tables.** `FILTER_VALUE_TYPES` gives each op the shape of its value (`value`, `between`, `period`, `list`, `blank`), and `OPERATORS` gives each filter type its ops. A field's filter type (`text`, `number`, `date`, `choice`, `array`) follows from its def and picks its operators; `blank` and `not_blank` need `nullable`.
- **The query.** `QueryState` is `filters`, `combine` (`and`, or `or` for Match any), `search`, `sort` (1 to 3 columns), `group` (0 to 2 fields) and a `cursor`. A `Filter` is `{ field, op, … }` with one variant per value; values travel as strings and `null` in a list means blank. A negation keeps a blank cell unless blank is listed.
- **Values.** `filter-values` converts number and day bounds and turns browser-only intent into literal filters: `in_period` into a `between` on the grid's calendar, `none_of` over fixed values into `any_of` of the rest.
- **One condition.** What a filter means is decided once, in core's `condition` module. `buildQueryCondition(def, query)` turns a literal query (its filters under Match all or any, and its search) into a `Condition`, a small tree of plain nodes tagged by `type`: `and`, `or`, `not`, `compare`, `row`, `null`, `empty`, `in`, `has_any`, `has_all` and `text`. `buildKeysetCondition(def, query)` turns the sort and cursor into where the next page starts. The builders hold all the meaning: blank is no value, an empty text or an empty list; a negation keeps a blank cell on a nullable field unless blank is listed; a range is its sides, an excluded one the sides outside it; text matches ignore case and the value's spaces. A condition reads as SQL does: a test of a missing value is unknown, and a row is kept only when its condition is true. Each source only executes it: the memory source evaluates it against a row, the SQL source prints it as parameterised SQL, the PostgREST source in PostgREST's filter syntax. Each executor switches exhaustively over the node types, so a new node does not compile until every source handles it.
- **Validation.** `validateFilterOps` checks each filter's operator against its field's filter type (`invalid_op`); `validateQueryValues` checks shape and values against the def. Both return a `Problem` code, never English. The browser falls back to the default query on a URL that fails them; an application may run them on its server too.
- **The URL codec.** `encodeQuery` and `decodeQuery` are the page URL's codec. Filters are `f.<field>.<op>=<value>` (repeated per list value, `_empty` for blank, `min..max` for a pair), then `match=any`, `q`, `sort`, `group` and `cursor`; defaults are left out. Decoding is forgiving and validation decides. The React package adds `layout` and `edit` beside them. An application may reuse the codec for its own requests; the library sends none.
- **Problems.** A `Problem` is `{ code, params }`. `SourceError` is the error that carries one; `toProblem` reads any thrown value or returned problem into one, and an abort is never a problem.

## 2. Act

Decides, from the def alone, what the query can express and what it may become next. Nothing here asks whether a query will run fast or at all: that is the application's answer, given after the request.

- **Capabilities.** `DataSourceCapabilities` is what the query contract can express on this grid: `filterOps` per field (every operator of its filter type), `sortFields` and `thenByFields` (every column with a value in every row, plus `reorderField`), `groupFields` (every choice or text field), `searchFields`, `combineOr` (false under a scope) and `holdsAllRows` (a client grid). `listGridCapabilities(def)` builds it. It decides what the URL may hold and what an action may produce, not what the UI shows.
- **Availability.** A pure function of the def, the capabilities, the query and the functions supplied. `applyAction` changes the query and refuses a result the contract cannot express. `listAvailability` says which controls are available next; a control is unavailable only for a reason the browser knows for certain (`sort_limit`, `group_limit`, `edit_mode`, `none_of` with nothing left), and a feature whose function is absent has no control at all.
- **Wrappers.** `withScope` ANDs fixed filters into every read without touching the query, URL or chips, withdraws Match any, and drops the scoped fields from the filters and groups it allows. `withLiteralFilters` turns `in_period` and `none_of` into literal filters so a grid function never sees them. Both go through `mapSourceQueries`, which names every query-taking member once.
- **Manual order.** The reorder model decides when the order handle drags, switches to manual order or is unavailable, and places a row halfway between its neighbours (`placeBetween`, decimal arithmetic rounded to 15 significant digits): at an end, the next whole number past its neighbour; with no room, `reorderRows` spreads the rows ranked in the two units above the lower rank's floor (`spreadRank`), the moved row beside its anchor. Only core computes ranks: `planRowMove` plans a `MoveWrite[]` (`{ id, expected, rank, lane? }`, the moved row first) from the rows held, reading at most one more page, and `reorderRow` and `changeLane` only write it under an expected-rank check. `normalizeRowMove` checks a move before it is planned; core's `MOVE_CHECKS` describe how a source checks a write list, which memory evaluates (`evaluateMoveChecks`) and the SQL package prints into its statement and into the PostgREST source's database function (`printMoveFunctionSql`), so every source refuses `invalid_value`, `unknown_row`, `move_conflict` and `transition_refused` alike (`docs/QUERY-OBJECT.md`).

## 3. Data

### Data source

The one interface between the stores and the data. The stores and the React adapter talk only to a `DataSource`, and the provider builds it from what the application passed.

- **A client grid** is given `rows`, an array or a promise of one. `createMemorySource(def, rows)` returns `GridFunctions` that run the whole contract over it in the browser: filters, sort, search, groups, counts, totals, facets, options, export, edits and moves. Every function is supplied, and each awaits a promise of rows.
- **A server grid** is given `GridFunctions`. `rows(query, signal)` is required and answers `{ rows, nextCursor }` for a `RowsInput` (the query plus `limit`). The rest are optional, each lighting up its feature only when supplied: `count` (`{ count, capped }` for a `CountInput` with `exact`), `laneCounts` (one `{ lane, count, capped }` per lane for a `LaneCountsInput`), `laneRows` (one `{ lane, rows, nextCursor }` per lane for a `LaneRowsInput`, the board's first pages; without it there is no board), `totals`, `facets` (for a `FacetsInput` naming its fields), `options`, `groups`, `export`, `saveEdits`, `changeLane`, `reorderRow` and `transitions`.
- **One adapter.** `createGridSource(def, functions, { holdsAllRows, timeZone })` turns grid functions, the memory source's or the application's, into the internal `DataSource`: features from which functions exist, capabilities from `listGridCapabilities`, literal filters through `withLiteralFilters`. The provider passes `holdsAllRows: true` for `rows`. An application that keeps rows in the browser yet wants a server grid's shape passes `createMemorySource` as `server` (the demo's editing grid).
- **Ready-made functions.** `createSqlSource(def, execute, { edit, lookups })` writes parameterised SQL over one view and leaves running it to the application's executor, and supplies every grid function, moves included under `edit`. `createPostgrestSource(def, client, options)` reads the same view through PostgREST, with moves and edits only through the functions the application names. Each pages by keyset with a cursor of its own, so a grid reads every page through one source.
- **Query objects.** Core builds one plain object per request (`buildRowsQuery`, `buildCountQuery`, `buildLaneCountsQuery`, `buildTotalsQuery`, `buildFacetsQuery`, `buildGroupsQuery`, `buildOptionsQuery`, `buildExportQuery`) and turns answers back with `toPageResult` and `toCountResult`; the memory source evaluates each object, the SQL source prints it as SQL and the PostgREST source as a read. The rules they carry (code-point text order, blanks last ascending, `foldCase`, instants, UUIDs, keyset paging in every source, the count cap, decimal totals, one blank bucket, the export ceiling) are in `docs/QUERY-OBJECT.md`.
- **The search.** Core's `search` module splits the search on whitespace into at most eight words (`listSearchWords`). A row matches when every word matches at least one search field, in any order and in any fields: an AND over the words of an OR over the fields (`listSearchMatches`). A text or choice field matches a word that it contains, ignoring case; a choice field matches its stored value, not its label. A number field matches a word that parses as that number, by equality after the conversion a filter uses (`toNumberBound`), so "15" never matches 150; a word that is no number leaves the number fields out of its OR. The search is part of the query's condition: the SQL source prints `(name ILIKE $1 OR number = $2::bigint) AND (…)`, one group per word, and PostgREST `and(or(name.ilike.*w1*,number.eq.12),or(…))`, so Postgres can read each field's own index. Each searched text field wants a trigram index for speed: the demo's `orders.customer_name` has one, and a two-word search on it never scans the table. The conformance cases pin this for all three sources.
- **Conformance.** `@kikstart/filter-grid/conformance` holds one def, its rows and the cases every source must answer alike, refusals included: code-point names, empty text, blanks in a sorted column, a `*` search, an offset-less wall time, an uppercase UUID, a decimal total, a blank facet and each move refusal. The memory source runs them in unit tests, the SQL and PostgREST sources against a real database in the demo's `test:db`.
- **Refusals.** Any function may refuse by throwing or by returning a problem `{ code, params }`. The adapter turns either into a `SourceError`; the store that called it keeps what it had and holds the problem, and the React layer shows the `errors.<code>` message from core's `./messages`. An aborted request is no refusal and shows nothing.
- **Results.** A count is `capped` or exact; a total is available or unavailable with a code; groups carry `truncated`. A `groups` answer is one level.
- **Which groups.** Past `GROUP_LIMIT` every source keeps the groups `GROUP_KEEP_ORDER` picks: the largest first, ties by value in the field's own sort order (numbers numerically, instants chronologically, text by code point, the same order a sort on that field uses), the blank bucket after a value of the same count. The SQL source cuts in one statement, the PostgREST source in one aggregate read ordered by `count()` with a limit (and one for the blank rows), the memory source in memory. `sortGroups` then orders the kept groups for display, by option order or largest first.
- **Browser bounds.** `pageSize` (default 500), `editLimit` (default 500) and the `editable` fields are provider props. The count cap, the page clamp and the export ceiling are core constants every source applies; a statement timeout is the application's.

### Store

Where a query becomes live data. Stores are plain objects outside React, so the core works in any framework, with one-way flow: action → store → derived stores → layout, and store → URL. A navigation (Back, Forward, a link, a pasted URL) comes in as an action like any other, and nothing writes back.

```mermaid
flowchart TB
  subgraph react["React · @kikstart/filter-grid-react"]
    ui["Components<br/>./ui"] --> hooks["Read hooks<br/>useStoreValue"]
    provider["Provider<br/>builds the query, row, summary<br/>and label stores once"]
    bound["DataGrid · StatusBoard<br/>build GroupStore · BoardStore"]
    url["UrlSync<br/>writes the URL · reads navigations"]
  end
  subgraph core["Core · @kikstart/filter-grid"]
    query["QueryStore<br/>query · layout · history"]
    rows["RowStore<br/>pages rows"]
    summaries["Count · Total · Facet<br/>QueryResource"]
    label["LabelStore<br/>id → label"]
    groups["GroupStore<br/>query snapshot"]
    board["BoardStore<br/>lane rows · lane counts"]
    query --> rows & summaries & label
    groups --> groupRows["a RowStore per open group"]
    board --> laneRows["a RowStore per lane · one grouped lane count"]
  end
  subgraph data["The application's data"]
    source["DataSource<br/>scope · literals"] --> memory["rows → memory GridFunctions"]
    source --> server["GridFunctions → its own server"]
  end
  hooks --> query
  provider -- "dispatch(action)" --> query
  bound --> groups & board
  query --> url
  url -- "navigation: replace" --> query
  core --> source
```

- **One primitive.** `createStore` is a value, `get`, `set` and `subscribe` over one emitter, the exact shape `useSyncExternalStore` takes.
- **The query store.** `QueryStore` holds the query, the layout (`table`, `list`, `board`), Edit mode and how the last change writes history, and nothing loaded. It applies actions against the capabilities and normalizes any query it is given: one the def cannot hold falls back to the default. The provider hands it a completion step that puts back a required filter in the same change, so Reset or a cleared chip never drops one and the history write is kept. A filter, sort, layout or reset pushes a history entry; the search replaces. A change that touches several parts of the query at once (Add filter's removals and seeds, a sort with a filter) is one `batch` action, applied step by step in core and emitted once, so the URL is written once and every data store loads once; it pushes unless every step is a search. Reason: one user action makes a fixed few requests, and a loop of dispatches made one load and one history entry per step. While Edit mode is on it refuses every action and layout change; only `replace`, which a navigation uses, still lands.
- **Followers.** Everything else follows the query store, calls the application's function and aborts the request it replaces, and only while something reads it (`subscribeOnDemand`): the first subscriber starts a store, the last one to leave stops it and aborts its request, a change no one reads asks nothing, and the next reader loads the query once, or nothing when the query has not moved. Reason: a store read by nothing on screen is a request no one sees; the board's toolbar once started the table's row store (a `limit=501` read) only to learn whether the table was refused. The summaries go blank on the shown layout's refusal, read by core's `createRefusalStore`: the board's from its own store, which `StatusBoard` hands the provider while mounted, the table's and the list's from the row store, each only watched (`watch`), so reading a refusal never loads a page.
  - `RowStore` loads cursor pages for the table and the list. A refused page keeps the rows it had and holds the problem. Its `settled` gate answers whether the first page came back, and a server grid's summaries ask nothing when it did not.
  - `GroupStore` loads the first level's headers, then a parent's children when it is expanded (one request under the parent's group filters, the remaining keys as the group), and a row store per open leaf. Each node keeps its own `truncated`, `status` and `error`; collapsing keeps the children.
  - `BoardStore` reads every lane's first page in one `laneRows` request and hands each page to that lane's row store, which pages on alone (Load more is one lane's request), and every lane's count in one `laneCounts` request, which it repeats after a move between lanes, in manual order when the def has a `reorderField`, and hands moves to the application.
  - Count, totals and facets are one type of resource (`createQueryResource`) that starts on its first subscriber, and asks for nothing when its function is absent. The facet store counts only the fields its mounted panels watch (`watch(field)`, which `FacetPanel` calls through `useFacetState(field)`), and asks nothing with no panel mounted. On a server grid they wait for the row store's page (`settled`) before they ask, so a full-table summary never slows the rows; in memory there is nothing to wait for.
  - `LabelStore` holds lookup labels. It gathers the selected values it has no label for, per field, until the next microtask, and asks `options` once per field with `{ values }`, so a link with twenty customers selected is one lookup.
- **Saved views.** A saved view is a name, a query string and column state. Applying one replaces the query store with a push, decoded like a URL.
- **Derived data.** Chips (`listFilterChips`), CSV export from memory (`encodeCsv`), formatting and averages are pure functions over the query and results.

## 4. React

### Provider

- **The provider.** `FilterGridProvider` takes the def; either `rows` or `server` (the `GridFunctions`); and optional `scope`, `pageSize`, `editLimit`, `editable`, `urlPrefix`, `queryString`, `initialPage`, `columnPersistence`, `viewPersistence` and `timeZone` (read once by `resolveTimeZone` and handed to the source and the formatter, see QUERY-OBJECT.md). It builds the query, row, count, total, facet and label stores and the column, layout and selection state once, and puts them in context as `state`, `actions` and `meta`. `DataGrid` builds its `GroupStore`, and `StatusBoard` its `BoardStore`, while mounted. `StaticFilterGridProvider` leaves the URL alone and takes a `queryString`.
- **Filters and sorts.** The def's `filters` entry is a field key or `{ field, label?, control?, operator?, parked?, required?, initialValues? }`: `control` picks the input (`text`, `number`, `date`, `select`, `combobox`), `operator` fixes the operator (otherwise the operators of the field's filter type apply), `parked` puts it under "+ Add", `initialValues` seed it, and `required` keeps it always shown and active, falling back to `initialValues` when cleared. The sort choices are the `sortable` fields, the field's type wording the directions; a sort that is not a visible column is a hidden `sortable` field. The filter bar, sidebar and phone drawer and the sort control compose from the def; the provider takes no filter or sort defs.
- **Hooks.** Each state hook (`useQueryState`, `useRowsState`, `useCountState`, `useColumns`, …) reads one store through `useSyncExternalStore`, never a mutable object in render. `useCapabilities` reads the fixed capabilities, `useFeatures` which optional functions were supplied, and `useAvailability` derives from them and the query, cached per query.
- **URL sync.** The provider reads the URL itself. The store starts from the `queryString` prop, so the server and a hydrating client render the same, and one layout effect, which runs before any child's effect, enters the real address and subscribes the sync to `createBrowserUrl`. That is told of a change by the Navigation API's `currententrychange`, or by `popstate` where a browser lacks it, which then follows Back and Forward but not a router's push to the same page. A grid owns only its own keys (`listUrlNames`); `urlPrefix` namespaces two grids on a page, and a change to the pathname or to another key is ignored. `createUrlSync` is one-way: the store is the only writer, a push at once and a replace throttled to 250 ms, and a URL that differs from the store's own enters only as a `replace`, so its own write's echo already matches and nothing is written back. A traverse drops a pending replace; another script's push flushes it first. A URL the def cannot hold seeds the store and is left as it is. `initialPage` seeds the row store, so a server render shows the first page and the browser continues from its cursor. `StaticFilterGridProvider` follows its `queryString` the same way, with a writer that does nothing.
- **Persistence.** Column state and saved views persist through `ColumnPersistence` and `ViewPersistence`, which the application may supply; the default is local storage keyed by the def's `id`.

### Components

Built entirely on UI SDK components and behaviours: no hand-written primitives, no native `<select>` or date input, no table library.

- **One layer.** Each component (`./ui`) exists once and reads its grid (the query, the rows, the source, the URL state) from the provider through the hooks; its props are presentation and the application's callbacks. Two grids on one page are two providers. A custom UI builds on core's stores, core's `./ui` behaviours and the hooks.
- **Unavailable controls.** A control carries `disabled` and a `reason`. A select or input with a reason stays focusable as read-only and carries the reason as its description, so the keyboard reaches it and a screen reader reads why.
- **Refusals.** A refused request shows its message where its result would be: the grid's status, the count, the totals, the export button, the board lane. A refused rows request is said once, as one alert in the grid's status: the previous rows stay, dimmed as stale, and the load status, the end of results, the count, the totals and the facet counts go blank rather than describe a query that has no results.
- **Filters.** `FieldFilter` is one control per filter def: an operator select (absent when the def fixes the operator), then a value editor picked by the operator's value or by `control`. `FilterBar`, `FilterSidebar` and the phone drawer render the def's filters in order, the shown ones first; "+ Add" lists the parked ones and adds or removes controls as layout state. `CombineToggle`, `GroupControl`, chips and `FacetPanel` sit beside them.
- **The table.** `DataGrid` is a compound (`Root`, `Toolbar`, `Status`, `ColumnsMenu`, `Selection`, `Body`, `Totals`) over one virtual list, with sort headers, a header menu, cell tooltips, selection, row open and actions, manual-order handles, row numbers, two group levels and a totals footer. A field's `sortable`, and its place in the def's `filters`, decide what its header menu offers. Cells render as plain elements under a row part. A cell of the application's comes from the `cells` prop (`GridCells`) on `DataGrid`, `CardList` and `EditableDataGrid`, never from the def.
- **The other layouts.** `CardList` fits one to four cards per row. `StatusBoard` holds lanes with drag and keyboard moves, within and across lanes, and a count per lane. `LayoutSwitch` moves between the three. `PagedList` is the server-rendered list: cards in document flow with no virtualisation, and Load more as a `rel="next"` link that opens the next page without script and appends it with script.
- **Words and look.** Every sentence comes from `./messages`' `en.json` or the application's `messages`, through `useFormat()`; counts use ICU plurals. `styles.css` styles only `qg-` elements from the `--ui-*` tokens.

## Editing

Editing is secondary to querying and lives behind `./edit` entry points; `EDITING.md` holds the behaviour and the plan. A test in core and one in React assert that no read entry point reaches an edit module.

- **Drafts.** `createDraftStore` (core `./edit`) keeps drafts by row and field with the value each one expects the cell to hold (`expected`), an undo history, and the invalid, refused and conflicting cells. The row store is untouched until a save succeeds, then the session patches the written rows in one batch (`patchRows`) and drops those the query no longer matches.
- **One check.** `validateCellValue` checks a value against its field. The browser runs it when an edit ends, and the memory source runs it before writing. `parseCellText` and `formatCellText` turn typed text into a value and back, strictly.
- **Saving.** `saveEdits(edits)` sends `{ id, field, value, expected }` cells and answers `{ saved: true, rows }` or `{ saved: false, failures }`. Nothing is written when anything fails. A server grid edits only when it supplies `saveEdits` and names the `editable` fields; the demo's orders edit is one locking statement that compares every expected value first.
- **Edit mode.** It is on the query store and in the URL (`edit=1`), only on the table layout and never while the query is grouped. While it is on, the store refuses query and layout changes, and every query control (filters, chips, facets, sort, search, Match any, grouping, the layout switch, saved views) is unavailable with the `edit_mode` reason (`lockAvailability`). A navigation is the only thing that moves the query: one that leaves Edit mode or changes the query discards the drafts and the grid shows how many. Closing the tab with drafts gets the browser's warning, and a link to another page asks first.
- **Ownership.** `EditableDataGrid` (React `./edit`) owns Edit mode: it fetches the session chunk once, creates the session and hands it down to the edit bar, the prompt and the grid through `GridEditContext`, and it shows the discarded notice after a navigation out.
- **The session.** Plain TypeScript in core, one file per job under `edit/session`, exported from `./edit` and handed its formatter; its key, sheet and text handling is in `./ui`. React's `edit/session` only draws it.

## Cross-cutting

- **Localization.** Core emits codes and params, and core's `./messages` holds the nested ICU catalogue (`en.json`) and `formatMessage`, which looks a key up in the application's maps, innermost provider first, then in English, then returns the key, and never throws. The provider takes `messages`, `locale` and `currency`; the application's own codes are `errors.<code>` keys. The edit session is handed a formatter and imports no React. Right to left works: logical properties, `insetInlineStart`, and every message, count and value inside `<bdi>`.
- **Theming.** The library reads the application's `--ui-*` tokens and defines none.
- **Scale.** A client grid filters its whole array on every change: instant at hundreds of rows, under a frame at a few thousand. A server grid costs what the application's functions cost; both ready-made sources leave what is too expensive to the database's statement timeout and refuse a cancelled statement as `query_timeout`, so one filter runs or times out alike on either; the PostgREST source asks for an exact count and clamps it to the cap. A role the browser reaches is bounded by its own timeout and the API's row cap, not by the caps in the source.
- **Invariants the tests hold.** Core, the SQL source and the PostgREST source import no React, UI SDK, `pg` or DOM global, and only the SQL source writes SQL. No component holds English. A feature whose function is absent has no control. A refused request keeps the rows that were shown.

## Deferred

- **Out of scope by choice:** an ORM integration, auth in the sources, page numbers, Excel and PDF export, row forms and dialogs (`onRowOpen` and `rowActions` are the seam), permissions (the application's functions enforce them), and translations beyond English.
- **Grouping and reorder:** three or more group levels, reorder inside a group, and select-everything in a grouped grid.
- **Export:** the selected ids alone, groups as groups, and a background export job.
- **Editing:** the editors beyond text, copy in Edit mode, cut and paste, range edits, adding or deleting rows, and editing in the list or lanes (see `EDITING.md`).
- **Elsewhere:** full-text or vector search, case-insensitive equality and mixed currencies in one field.
