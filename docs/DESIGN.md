# query-grid design

query-grid is a filter and data grid for very large tables. This document says how it is built, layer by layer. The README says how to use it and holds the benchmarks.

## Principles

1. **Definition-driven.** The application declares each grid once and each package reads its own slice. What can be filtered and sorted comes from the data alone: on a server grid, from the indexes declared on the def's indexed slice (core's `IndexedGridDef`, read by the planner); on a client grid, everything can be. A field def says nothing about filtering, and which filters show is a layout choice.
2. **Plan-driven.** The UI reflects what the data layer can do. A filter, sort, search or group is **allowed** when the data can answer it at all: on a server grid, when its indexes answer it, directly or over a narrowed set; on a client grid, always. That is fixed per grid and field. An allowed control is **available** when the current query can use it right now, within budget: an index answers it at any size, or it runs over a narrowed set, counted first and refused past `narrowLimit`. Otherwise it is **unavailable**: the control stays visible, disabled, with its reason, never hidden. Very large data sets are never a constraint: every request is bounded by a page size, a cap, a time budget or the narrowed-set limit. The server refuses anything outside the plan.
3. **One core, assembled per layout.** Composition, not a monolith: the filter bar, sidebar, chips, facets, count, totals and layouts are separate parts around one query state that none owns. Three layout components share one query, its stores and the provider: `DataGrid` (rows and columns, typically admin), `CardList` (cards fitted per row to the width, typically end users, such as a product list) and `StatusBoard` (lanes with drag moves). Each is a thin assembly of shared UI SDK behaviours (`row-features`, the row picker, the virtualizer, cells), not a new grid stack. No layout needs its own data layer: the board adds one query per lane (`getLaneQueries`) and writes moves.

Together these make query-grid agent-friendly by design. A def is plain data an agent can generate, and `normalizeStoredGridDef` checks it. The queries an agent builds are safe, because the planner and the server bound them. An unavailable control returns a reason code an agent can read. It becomes agent-ready once the bound components expose their availability and query actions as UI SDK agent tools.

## Packages and layers

Three npm packages, released together at one version. One query contract lives in core; the others import it and never copy it. Every symbol has one home. The library has no domain names: the application passes its defs in.

| Package                         | Depends on          | Entry points                                          | Never imports            |
| ------------------------------- | ------------------- | ----------------------------------------------------- | ------------------------ |
| `@kikstart/query-grid`          | nothing             | `.`, `./http`, `./memory`, `./edit`                   | React, DOM globals, `pg` |
| `@kikstart/query-grid-react`    | core, React, UI SDK | `./components`, `.`, `./ui`, `./edit`, `./styles.css` | `pg`                     |
| `@kikstart/query-grid-postgres` | core                | `.`                                                   | React, `pg`              |

Core is three layers, each depending only on those above it. Two adapters build on core as siblings, not one chain: React in the browser and Postgres on the server. The data source is the seam: core's `createHttpSource` calls the Postgres `createGridHandler`, so Execute spans the network.

| #   | Layer                | Package  | Answers                                          | Main files                                                                                                                                                     |
| --- | -------------------- | -------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Define               | core     | What is a grid, a filter and a query?            | `grid-def`, `operators`, `query-state`, `filter-values`, `query-validate`, `query-url`                                                                         |
| 2   | Plan                 | core     | Can this query run fast, and how?                | `indexes`, `capabilities`, `query-actions`, `index-rules`, `scope`, `literal-filters`, `reorder`                                                               |
| 3   | Execute: data source | core     | Where do rows come from?                         | `data-source`, `limits`, `http-source`, `memory-source`, `stored-def`                                                                                          |
| 3   | Execute: store       | core     | What is loaded now?                              | `store`, `query-store`, `query-resource`, `row-store`, `groups`, `board`, `summary-stores`, `label-store`, `limits-store`, `availability-store`, `saved-views` |
| 4   | React                | react    | How does the user see, press and reach the URL?  | `react/query-grid-provider`, `query-grid-hooks`, `url-sync`, `components/*` (base), `ui/*` (bound)                                                             |
| 5   | Postgres             | postgres | How is a query checked and answered in Postgres? | `index-defs`, `sql-builder`, `query-runner`, `schema-ddl`, `grid-handler`                                                                                      |

## 1. Define

The vocabulary every other layer speaks: plain data and types, no I/O.

- **The def.** `BaseGridDef` holds `id`, `fields`, `defaultSort` and the grid-wide choices `aggregateBy`, `laneField`, `totalFields`, `searchFields`, `reorderField` and `key`. A field is its `key`, `label` and `type` (`id`, `text`, `enum`, `integer`, `decimal`, `money`, `boolean`, `date`, `datetime`, `array`), value hints (`nullable`, `options`, `lookup`, `maxValues`, `currency`) and display hints. Each package adds a layer under its own name:

  | Type              | Package  | Adds                         |
  | ----------------- | -------- | ---------------------------- |
  | `BaseGridDef`     | core     | the def above                |
  | `IndexedGridDef`  | core     | `indexes`                    |
  | `GridDef`         | React    | a `cell` on any field        |
  | `PostgresGridDef` | Postgres | `table` and `aggregateTable` |

- **Indexes.** An `IndexDef` is a btree `{ filter, sort }` (the filter columns, the sort columns, then the key), a trigram `{ text }` or a GIN `{ array }`. A sort index with several `sort` columns declares exactly that composite order, one direction throughout. `reorderField` implies `{ filter: [], sort: [column] }`, and with a `laneField` also `{ filter: [laneField], sort: [column] }` (`listGridIndexes`).
- **Key and manual order.** `key` names the row's identity (`id` by default): ids, selection, moves, the tie-break sort and the cursor read it. `reorderField` is a hidden decimal column, never a field: it sorts, pages and reorders, and nothing filters or exports it.
- **One operator table.** `OPERATORS` gives each operator its value shape (`one`, `pair`, `list`, `preset`, `none`), the field kinds it applies to and the index kinds that answer it (`null` when only the narrowed set does). A field's kind follows from its def; `blank` and `not_blank` need `nullable`. Filters, the URL, the menus, the labels, the SQL and the planner all key off it.

  | Op                                                                                         | Text | Number | Date | Choice | Array |
  | ------------------------------------------------------------------------------------------ | ---- | ------ | ---- | ------ | ----- |
  | `equals`, `not_equals`                                                                     | ✓    | ✓      | ✓    |        |       |
  | `contains`, `not_contains`, `starts_with`, `ends_with`                                     | ✓    |        |      |        |       |
  | `greater_than`, `greater_or_equal`, `less_than`, `less_or_equal`, `between`, `not_between` |      | ✓      | ✓    |        |       |
  | `in_period`                                                                                |      |        | ✓    |        |       |
  | `any_of`, `none_of`                                                                        |      |        |      | ✓      | ✓     |
  | `all_of`                                                                                   |      |        |      |        | ✓     |
  | `blank`                                                                                    | ✓    | ✓      | ✓    | ✓      | ✓     |
  | `not_blank`                                                                                | ✓    | ✓      | ✓    | ✓      |       |

- **The query.** `QueryState` is `filters`, `combine` (`and`, or `or` for Match any), `search`, `sort` (1 to 3 columns), `group` (0 to 2 fields) and a keyset `cursor`. A `Filter` is `{ field, op, … }` with one variant per shape; values travel as strings and `null` in a list means blank. A negation keeps a blank cell unless blank is listed.
- **Values.** `filter-values` turns comparisons into one bounds model (a day on a datetime is the whole day), tests rows in memory, and turns browser-only intent into literal filters: `in_period` into a `between` on the viewer's calendar, `none_of` over fixed values into `any_of` of the rest.
- **Validation.** `validateQueryValues` checks shape and values against the def and returns a `Problem` code, never English. Both sides run it: the server refuses, the browser falls back to the default query.
- **The URL codec.** `encodeQuery` and `decodeQuery` are the only codec: page URL, request and server all use it. Filters are `f.<field>.<op>=<value>` (repeated per list value, `_empty` for blank, `min..max` for a pair), then `match=any`, `q`, `sort`, `group`, `cursor` and `view`; defaults are left out. Decoding is forgiving and validation decides.

## 2. Plan

Decides, from the def and its indexes alone, what can run and how. The browser and the server run the same functions, so the UI never allows what the server would refuse.

- **Classify.** Each filter is answered by an equality index, a range on a sort index's first column, an index of its own under the search budget (a text index with 3+ characters, or an array index), or the narrowed set. The operator's index kinds are tried in order.
- **Split.** `planQuery` splits a query into the core one index answers (equality filters, the sort, one range on it) and the parts that run over that core's rows: Match any, a second range or one off the sort, a negation, a text or array filter with no index of its own, blank on a field no index holds, a group by an unaggregated field. A query with such a part is narrowed; the server counts the core first and refuses past `narrowLimit`. `isQueryRunnable` is the one yes or no.
- **Budgeted.** The search and a filter answered by its own text or array index cost what they match, so they run under the time budget (`isQueryBudgeted`). The search combines only with equality filters.
- **Capabilities.** `DataSourceCapabilities` is what a source can answer: `canRun` for one query, `filterOps` for what is allowed, plus the sort, then-by, group, subgroup and search fields and behaviour flags (`holdsAllRows`, `searchIsOrdered`, `narrowLimited`, `combineOr`, `isFacetCountExact`). `gridDefCapabilities` builds them from the indexes; `memoryCapabilities` allows everything. Nothing else reads the indexes.
- **Availability.** `applyAction` changes the query and refuses a result the capabilities do not answer. `listAvailability` says which allowed controls are available next, given the narrowed size last counted; `explainUnavailable` gives the reason as a code.
- **Group.** One level by an aggregated field reads the aggregate; any other runs over the narrowed set. A second level nests only two aggregated fields under an aggregate query, and a filter it cannot follow drops it and keeps the first.
- **Index rules.** `validateIndexDefs` and `validateDefaultSort` check an index set: the default order must run one way from an index with no filter.
- **Wrappers.** `withScope` ANDs fixed filters into every read without touching the query, URL or chips, and withdraws Match any. `withLiteralFilters` turns `in_period` and `none_of` into literal filters so the server never sees them. Both go through `mapSourceQueries`, which names every query-taking member once.
- **Manual order.** The reorder model decides when the order handle drags, switches to manual order or is unavailable, and places a row halfway between its neighbours (`placeBetween`).

## 3. Execute

### Data Source

The one interface between the grid and its data. The stores and the React adapter talk only to a `DataSource`.

- **The interface.** A `DataSource` is its `capabilities` plus one async function per read (page, count, totals, facets, options, groups, narrowed size, limits, export, transitions) and per write (`changeLane`, `reorderRow`, `saveEdits`), and `matchesRow`, which tests one row against a query in the browser. Every read takes an `AbortSignal`.
- **Honest results.** Each result says how it was answered: a count is `aggregate`, `capped` or `exact`; a total is available with its source or unavailable with a code; groups carry `source` and `truncated`, and a header may hold `children`.
- **Two implementations.** `createHttpSource` (`./http`) calls the server's handler and builds its capabilities from the def, so it allows exactly what the server accepts. `createMemorySource` (`./memory`) runs the same contract over an array, with every operator allowed. Both are wrapped by `withLiteralFilters`.
- **Limits.** `GridLimits` (page size, count cap, search cap, search budget, narrowed-set limit, export limit, edit limit) are set on the server. The browser holds no copy: it reads them from responses and `/limits`, which also names the editable fields.
- **Stored defs.** `normalizeStoredGridDef` turns an untrusted stored def into one built from known keys, or a list of problem codes. It checks shape, not truth: declared indexes are claims to check with `listMissingIndexes`.

### Store

Where a query becomes live data. Stores are plain objects outside React, so the core works in any framework. It's a reactive store built on the observer pattern, with one-way flow: action → store → derived stores → view.

```mermaid
flowchart TB
  subgraph react["React · @kikstart/query-grid-react"]
    ui["Bound UI<br/>./ui components"] --> hooks["Read hooks<br/>useStoreValue"]
    provider["Provider<br/>builds stores once"]
    url["UrlSync<br/>query ⇄ URL"]
  end
  subgraph core["Core · @kikstart/query-grid"]
    query["QueryStore<br/>query · view · history"]
    rows["RowStore<br/>pages rows"]
    summaries["Count · Total · Facet<br/>QueryResource"]
    label["LabelStore<br/>id → label"]
    availability["AvailabilityStore<br/>loaded search · narrowed size"]
    limits["LimitsStore<br/>source only"]
    groups["GroupStore<br/>query snapshot"]
    board["BoardStore<br/>lane queries"]
    query --> rows & summaries & label & availability
    rows --> availability
    groups --> groupRows["a RowStore per open group"]
    board --> laneRows["a RowStore per lane"]
  end
  subgraph data["Data"]
    source["DataSource<br/>scope · literals"] --> transport["HTTP or memory source"] --> handler["createGridHandler"] --> pg["Postgres<br/>indexes"]
  end
  hooks --> query & availability
  provider -- "dispatch(action, availability context)" --> query
  url <--> query
  core --> source
```

Every arrow subscribes, reads or fetches, and points one way: no store writes into the one it follows.

- **One primitive.** `createStore` is a value, `get`, `set` and `subscribe` over one emitter, the exact shape `useSyncExternalStore` takes. There is no store library. Each store exposes only its own actions.
- **The query store.** `QueryStore` holds the query, the view (`grid`, `list`, `board`) and how the last change writes history, and nothing loaded. It applies actions and normalizes any query it is given: one nothing answers falls back to the default. A filter, sort, view or reset pushes a history entry; the search replaces.
- **The availability context.** `AvailabilityStore` derives the `AvailabilityContext` that `listAvailability` and the actions read: the capabilities, whether every match of an unordered search is loaded (read from the grid's `RowStore`, which it watches without starting) and the last narrowed size with its basis (from its own resource on `fetchNarrowed`, kept while the next one loads). It keeps its reference while nothing changes. `dispatch(action, context)` takes that context from the caller, so the provider's `dispatch` passes `availability.getState()`; a sort unavailable during a search becomes available once the rows say every match is loaded.
- **Followers.** Everything else follows the query store and aborts the request it replaces:
  - `RowStore` loads keyset pages for the grid and card list.
  - `GroupStore` loads group headers, one or two levels, and a row store per open leaf.
  - `BoardStore` loads a row store per lane, in manual order when the lane queries can run so, and writes moves.
  - Count, totals and facets are one kind of resource (`createQueryResource`) that starts on its first subscriber.
  - `LimitsStore` and `LabelStore` hold limits and lookup labels.
  - The row stores of `GroupStore` and `BoardStore` follow their own query stores and never touch the grid's availability context.
- **Saved views.** A saved view is a name, a query string and column state. Applying one replaces the query store with a push, decoded like a URL, so a view no index answers falls back as that URL would.
- **Derived data.** Chips (`listFilterChips`), CSV export (`encodeCsv`), formatting and averages are pure functions over the query and results.

## 4. React

### Provider

Connects React to the stores and the URL.

- **The provider.** `QueryGridProvider` takes the def, the source and an optional `scope`, builds every store once and puts them in context as `state`, `actions` and `meta`. `StaticQueryGridProvider` takes a `queryString` instead of a URL adapter.
- **Hooks.** Each hook (`useQueryState`, `useAvailability`, `useRowsState`, `useCountState`, `useColumns`, …) reads one store through `useSyncExternalStore`, never a mutable object in render.
- **URL sync.** The query lives in the URL through nuqs, a peer dependency. A grid owns only its own keys (`listQueryKeys`) and leaves every other parameter alone; `urlPrefix` namespaces two grids on a page.
- **Persistence.** Column state and saved views persist through `ColumnPersistence` and `ViewPersistence`, which the application may supply; the default is local storage keyed by the def's `id`.

### Components

What the user sees. Built entirely on UI SDK components and behaviours: no hand-written primitives, no native `<select>` or date input, no table library.

- **Base and bound.** A base component (`./components`) takes props and calls back; it knows no query, source, index or URL. A bound wrapper (`./ui`) of the same name reads the provider and renders it. A control may carry `disabled` and a `reason`.
- **Filters.** `FieldFilter` is one control per field: an operator select, then a value editor picked by the operator's shape. `FilterBar` and `FilterSidebar` take `fields` as the initial layout, and Add filter adds or removes controls as layout state, never in the def. `CombineToggle`, `GroupControl`, chips and `FacetPanel` sit beside them.
- **The grid.** `DataGrid` is a compound (`Root`, `Toolbar`, `Status`, `ColumnsMenu`, `Selection`, `Body`) over one virtual list. It holds sort headers with a menu per column, cell tooltips, selection with bulk actions, row open and row actions, manual-order handles, row numbers, groups with two levels and a totals footer. Cells render as plain elements under a row part.
- **The other layouts.** `CardList` fits one to four cards per row by its width. `StatusBoard` holds lanes with drag and keyboard moves, within and across lanes. Both share the grid's selection, open and actions through `row-features`.
- **Summaries and tools.** Count, totals, `ExportButton` (unavailable over the export limit), `SavedViews` and the view switch.
- **Words and look.** Every sentence comes from `messages.tsx` through `useMessages()`. `styles.css` styles only `qg-` elements from the `--ui-*` tokens.

## 5. Postgres

The server adapter. Checks a query and answers it in Postgres, without importing `pg`: the application passes a function that runs SQL.

- **Def validation.** `validateGridDef` checks a def against Postgres's rules before any migration: totals, currencies, aggregated fields (non-null, fixed options, at most 10,000 aggregate rows), the lane field and the default order.
- **Refuse first.** `assertDeclared` refuses before any SQL exists: an operator outside the field's kind, a browser-only operator, a query no tier answers, an unknown field, a value outside its type, too many values or filters, a bad cursor. Values are checked to what Postgres takes.
- **SQL.** One value is `= $n`, several `= ANY($n)`; SQL is never built from a value. Paging is keyset on the sort and the key. A narrowed query counts its core up to `narrowLimit`, then runs with `enable_seqscan = off`. The search is an unranked `ILIKE` over `searchFields` on a trigram index, under a 120 ms budget.
- **The aggregate table.** Keyed by every `aggregateBy` column, holding a row count and a sum per total field, kept current by triggers. An aggregate query (only non-null `any_of` on aggregated fields) reads its count, totals, facets and groups from it exactly; any other is counted or summed live up to a cap.
- **Migrations.** Generated from the defs: one `CREATE INDEX CONCURRENTLY` per declared index (`auto_` names), then a three-step aggregate backfill that is safe to resume.
- **The handler.** `createGridHandler` takes a fetch-standard `Request` and returns a `Response`. The routes share their names with `createHttpSource` through `./http`:

  | Route              | Answers                                             | Needs                        |
  | ------------------ | --------------------------------------------------- | ---------------------------- |
  | `GET /`            | a keyset page                                       | built in                     |
  | `GET /count`       | the count, capped unless `exact=1`                  | built in                     |
  | `GET /total`       | one result per total field                          | built in                     |
  | `GET /facets`      | counts and sums per aggregated value                | built in                     |
  | `GET /groups`      | group headers, with `children` for the second level | built in                     |
  | `GET /narrowed`    | the size of the rows the indexed filters leave      | built in                     |
  | `GET /limits`      | the `GridLimits` in force                           | built in                     |
  | `GET /export`      | the filtered result as streamed CSV                 | built in                     |
  | `GET /options`     | values and labels for a lookup field                | the `options` hook           |
  | `GET /transitions` | the allowed lane moves                              | the `moves.transitions` hook |
  | `POST /lane`       | moves a row to another lane                         | the `moves.change` hook      |
  | `POST /order`      | moves a row in manual order, optionally into a lane | a def with `reorderField`    |
  | `POST /edit`       | writes a set of cell edits, all or none             | the `edit` option            |

- **Errors.** An error body is `{ error, message, code, params }`. A refusal is a 400 (`narrow_first` past the narrowed limit), a refused transition a 409, a move whose row or neighbour is gone a 409 `move_conflict`, an aborted request a 499. Every response is `no-store` with `server-timing`, and every read runs under `request.signal`.

## Editing

Editing is secondary to querying and lives behind `./edit` entry points; `EDITING.md` holds the behaviour and the plan. A test in core and one in React assert that no read entry point reaches an edit module.

- **Drafts.** `createDraftStore` (core `./edit`) keeps drafts by row and field with the value each one expects the cell to hold (`expected`), an undo history, and the invalid, refused and conflicting cells. The row store is untouched until a save succeeds, then `refresh` reloads the first page without blanking the grid.
- **One check.** `validateCellValue` checks a value against its field (type, `nullable`, options, array items, `maxValues`, length). The browser runs it when an edit ends, and the memory source and the handler run it before writing. `parseCellText` and `formatCellText` turn typed text into a value and back, strictly: text that does not parse is an invalid draft, never a guess.
- **Saving.** `saveEdits(edits)` sends `{ id, field, value, expected }` cells and answers `{ saved: true, rows }` (the written rows, read as the page reads them) or `{ saved: false, failures }`, each failure a code for one cell; a conflict carries the value the cell now holds. Nothing is written when anything fails.
- **The server.** `POST /edit` exists only with the handler's `edit` option (`fields`, an optional `authorize`). Every cell is checked against the def and the editable fields before any SQL; the key and the manual-order field are never editable, and the lane field only along the board's transitions and only when `authorize` is set, because a lane edit never calls `moves.change`. One statement locks the rows in key order, compares each expected value and updates only when all match, with every value bound. It touches at most `editLimit` rows by primary key and adds no index, and aggregate tables stay exact because it is an ordinary `UPDATE`.
- **Edit mode.** It is on the query store and in the URL (`edit=1`), only on the grid view. A guard on the store holds a query change while drafts exist, so the prompt can save, discard or cancel it. While drafts exist the session also keeps the page on a copy of its own history entry, so a Back lands on the same URL and is asked about before it leaves; the copy goes when the drafts do, and read mode never adds one.
- **Ownership.** `EditableDataGrid` (React `./edit`) owns Edit mode. When the mode turns on it fetches the session chunk once (the Edit press waits for it inside `startTransition`, and a mode turned on by the URL or Back keeps the read grid and a busy Edit button until it lands), then creates the session in the same render and hands it down: the edit bar and prompt as siblings above the grid, and the grid's own rows and cells through `GridEditContext`. The grid stays the same element, and entering Edit mode is one commit. Nothing is passed back up: the grid attaches its sheet to the session the way an input attaches to a form.
- **The session.** Plain TypeScript, one file per job under `edit/session`: the shared core (drafts, status, settings), the sheet link (moves, focus, cell lookup), text editing, keys, problems, saving, conflicts and leaving. The React files there only draw it: the row and editor parts, the bar, the prompt, the notes and the conflict popover.
- **The editor.** One plain input in the active cell, drawn by the row, on UI SDK's `createInlineEdit` and the grid focus already in the sheet. It is uncontrolled, so a keystroke renders nothing. Typing mode and caret mode follow Excel.
- **Lag.** The edit bar renders after the cells, and in Edit mode a row entering the overscan mounts after the paint, so a key press paints only what it changed.

## Cross-cutting

- **Localization.** Core and the server emit codes and params; the React package turns them into sentences from one messages object. The locale and the currency are the application's, never a def's. Plurals and lists use `Intl`. Right to left works: logical properties, `insetInlineStart`, and every message, count and value inside `<bdi>`.
- **Theming.** The library reads the application's `--ui-*` tokens and defines none; dark mode is those tokens taking dark values.
- **Scale.** One interaction is one indexed page read, one capped count and one statement for every total. Every declared index is a real index, chosen per grid, and every write pays for it. The aggregate costs one or two row upserts per write and holds at most 10,000 rows. The narrowed set costs a count plus one pass over at most `narrowLimit` rows. A reorder writes one row.
- **Invariants the tests hold.** Core imports no React, UI SDK, `pg` or DOM global. The Postgres package imports no React or `pg` and defines no contract symbol. No base component imports a provider hook or holds English. A query encoded by core decodes on the server into the same SQL parameters. Every state reachable through the demo's available controls matches a declared index.

## Deferred

- **Out of scope by choice:** page numbers (keyset scrolling stays), Excel and PDF export, row forms and dialogs (`onRowOpen` and `rowActions` are the seam), permissions (the handler's hooks enforce them), translations beyond English, and settings toggles.
- **Not yet answered at any size:** a mixed-direction composite order, a first sort column with no index, a nullable sort column on a server grid, and an OR, second range, negation or text-with-index filter above the narrowed-set limit.
- **Grouping and reorder:** three or more group levels, a second level that is not aggregated or under a filter, reorder inside a group, and select-everything in a grouped grid.
- **Export:** the selected ids alone, groups as groups, and above `exportLimit` as a background job.
- **Editing:** the editors beyond text, copy, cut and paste, range edits, adding or deleting rows, and editing in the card list or lanes (see `EDITING.md`).
- **Elsewhere:** full-text or vector search, case-insensitive equality, a scope the handler enforces, facets under a scope on unaggregated fields, a migration CLI, `createGridHandler` in core, separate components and memory packages, and mixed currencies in one field.
