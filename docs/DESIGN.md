# filter-grid design

filter-grid composes a data grid, its filters and three layouts (table, list, board) from UI SDK's behaviours. It does not own data access: the application gives it rows, or functions that fetch them. This document is the current design, as short rules. The README says how to use it.

## Principles

1. **Composition from the ground up.** Instead of a data grid library beside a list library, the table, list and board are three compositions of the same parts, and filtering, search, sorting, grouping, selection and the row panel compose into each of them. UI SDK makes this possible: every layout is composed from its behaviours (virtualisation, focus, selection, drag), not built as a monolith.
2. **Agent-friendly by design.** Field, filter and sort defs are plain data an agent can generate; a refusal is a code with params, read as a sentence from core's `./messages`.

## Rules

1. **Core decides every rule, once.** What a filter means, order, blanks, time, limits, what may be edited or moved and which filters are offered are decided in core; the sources and the React package only carry them out. A rule stated in two places is a bug.
2. **Every source gives the same answer.** Memory, SQL and PostgREST answer every query and refusal alike; a difference is a bug, and the conformance cases hold it.
3. **One user action, a fixed few requests.** Never one per row, group, lane or selected value; if a backend cannot answer in one request, the design changes.

## What the grid owns

- **UI SDK owns the browser mechanics:** virtualisation, cell focus, ranges, selection, roving focus, drag reorder, transfer between lanes and inline editing. Core's `./ui` composes them into the grid's behaviours (the sheet, header row, column resizer, card virtualizer, board, row picker), so another framework binding reuses them; React only drives them.
- **The grid owns the query and the browser's half of loading:** one query model, the stores that follow it, three layouts and Edit mode; of loading only the next page to ask for, the rows it has, and when they are stale.
- **The application owns the data:** storage, indexes, caching, limits and timeouts, behind its `GridFunctions` or in the array it passes. The grid never holds a row model, a block cache or more rows than the user can reach.

## Packages

- Four packages, released together at one version: core (`@kikstart/filter-grid`), `-react`, `-sql` and `-postgrest`. One framework-free core, one package per UI framework and one per backend, so each is added and left out on its own.
- One query contract lives in core; the others import it and never copy it. The library has no domain names.
- Core, the SQL source and the PostgREST source import no React or `pg` (each package's `purity.test.ts`). Core is free of frameworks, not of the browser: `./ui` builds on `@ui-sdk/core`, and `createBrowserUrl` and `saveTextFile` touch `window`.

## 1. Define

- **The def.** `BaseGridDef` holds `id`, `key` (default `id`), `fields`, `defaultSort`, `laneField`, `totalFields`, `searchFields`, `filters`, `sorts`, `groups`, `reorderField`, `panel` and `yearStart`. `validateGridDef` refuses a def a source cannot serve when the source is made.
- **One list per kind.** The def's `filters` is the one place a field becomes filterable, `sorts` sortable and `groups` groupable, in the order the controls show them; a column is not a filter or a sort.
- **Groups are listed, not derived.** `groups` names only fields `isGroupField` accepts (choice or text, a lookup `id`, never an `array`), else `invalid_group_field`; absent, nothing groups. Because the def's author knows which columns group cheaply, and the statement timeout alone would guard an expensive GROUP BY.
- **Field keys.** One lowercase name of at most 59 characters (`FIELD_KEY`), so `<key>_sum` fits Postgres's 63; else `invalid_field_key`.
- **Operators.** `FILTER_VALUE_TYPES` gives each op its value shape (`value`, `between`, `period`, `list`, `blank`), `OPERATORS` each filter type its ops; a field's filter type follows from its def. `blank` and `not_blank` need `nullable`.
- **Default operators.** A date offers in period, between, on or after, on or before and the blanks; a choice offers only `in`, with blank as a "(blank)" item in the list when the field is nullable; a list field keeps `in`, `none_of`, `all_of` and `blank`. A filter def's `operators` narrows its field's list to an ordered subset, and that list alone drives the capabilities, the operator menu and the URL check; the operator menu shows only with two or more.
- **Filter defs.** A filter is hidden until added unless its def says `shown: true`; a required or active filter always shows.
- **Periods.** A date filter's `periods` lists built-in keys (one table in core), relative periods (`{ key, unit, from, to, untilToday? }` in whole days, weeks, months, quarters or years) and fixed periods (`{ key, first, last }`); absent, it offers the built-ins. Weeks start on Monday and the def's `yearStart` (month 1–12, default 1) starts quarters and years. The URL holds only the key, labels come from `periods.<key>` in the messages, and `validateGridDef` refuses a bad entry with its own code.
- **The query.** `QueryState` is `filters`, `combine` (`and`, `or` for Match any), `search`, `sort` (1 to 3), `group` (0 to 3) and `cursor`. Values travel as strings; `null` in a list means blank; a list holds at most the field's `maxValues` (default 20).
- **Blanks and text.** Not equals, not between, not contains and none of keep a blank cell unless blank is listed. `contains`, `starts_with` and `ends_with` ignore case; `eq` and `neq` compare exactly. On a `datetime` field a day means the whole day.
- **Literal filters.** `in_period` becomes a `between` on the grid's calendar before a grid function sees it, so a period moves with today.
- **One condition.** `buildQueryCondition` (filters, Match any, search) and `buildKeysetCondition` (where the next page starts) build a `Condition` tree; each source only executes it, with an exhaustive switch over the node types. A source never decides what a filter means, because that is how sources drift apart.
- **Conditions read as SQL.** A test of a missing value is unknown, and a row is kept only when its condition is true.
- **Validation.** `validateFilterOps` and `validateQueryValues` return a `Problem` (`{ code, params }`), never English; an abort is never a problem. The browser falls back to the default query on a URL that fails them, including an operator or period key the filter does not offer.
- **The URL codec.** `encodeQuery` and `decodeQuery`: `f.<field>.<op>=<value>` (repeated per list value, `_empty` for blank, `min..max` for a pair), then `match=any`, `q`, `sort`, `group`, `cursor`; defaults are left out. Decoding is forgiving and validation decides. The URL state (`url-state`) adds `layout`, `edit` and `row` beside them.

## 2. Act

- **Capabilities.** `listGridCapabilities(def)` says what the URL may hold and what an action may produce: operators per offered filter, sort and then-by fields, group fields (none on a server grid without `groups`), search fields, `combineOr` and `holdsAllRows`. `applyAction` refuses a result the contract cannot express.
- **Availability.** `listAvailability` marks a control unavailable only for a reason the browser knows for certain (`edit_mode`, `unavailable`). A feature whose function is absent has no control at all.
- **Scopes.** `withScope` ANDs fixed filters into every read, never into the query, URL or pills, withdraws Match any and drops the scoped fields from the filters and groups. A new scope is a new provider under a `key`. It is a convenience, not access control.
- **Manual order.** Only core computes ranks: `planRowMove` plans a `MoveWrite[]` (the moved row first) halfway between neighbours, or spreads a two-unit window when there is no room, reading at most one more page. `reorderRow` and `changeLane` only write it under an expected-rank check.
- **One move queue.** The table and the board save through one `MoveQueue`, so a move is planned only after the one before it is saved and patched in; a refusal or `move_conflict` reads the rows again.

## 3. Data

### Data source

- **A client grid** is given `rows`, an array or a promise of one; `createMemorySource` runs the whole contract over it in the browser and supplies every function.
- **A server grid** is given `GridFunctions`. `rows` is required; `row`, `count`, `laneCounts`, `laneRows`, `totals`, `options`, `groups`, `export`, `saveEdits`, `changeLane`, `reorderRow` and `transitions` each light up their feature only when supplied. Without `laneRows` there is no board. `export` is the application's own: it is given the query, the columns and the file name, and makes the file itself, downloaded, streamed or queued.
- **Ready-made functions.** `createSqlSource` writes parameterised SQL over one view and leaves running it to the application's executor; `createPostgrestSource` reads the same view through PostgREST, writing only through functions the application names.
- **Search.** At most eight words; a row matches when every word matches some search field. Text and choice fields match by containment ignoring case (a choice by its stored value); a number field matches a word that parses as that number, by equality. It is part of the condition, printed one OR group per word, so each field's own index serves it.
- **Refusals.** Any function may refuse by throwing or returning `{ code, params }`. The store keeps what it had and holds the problem, shown after the request, never predicted, because only the application knows what it will refuse.
- **Groups are cut in the database.** Past `GROUP_LIMIT` every source keeps the groups `GROUP_KEEP_ORDER` picks (largest first, ties in the field's own sort order, blank after an equal count), because grouping a free-text field in the browser downloads every row. `sortGroups` only orders the kept ones for display.
- **The count has no policy.** The library shows the number `count` answers: no cap, no estimate. A count too slow is the statement timeout's `query_timeout`, shown as "Count unavailable"; the statement timeout is the one rule for what is too expensive.
- **Browser bounds.** `pageSize` (default 500), `editLimit` (default 500) and `editable` are provider props; every other limit is a core constant or the application's.

### Store

- **Stores** live outside React, each `get`, `set` and `subscribe`, with one-way flow: action, store, followers, layout; store to URL.
- **The query store** holds the query, the layout, Edit mode and how the last change writes history, nothing loaded. It normalizes any query it is given, falling back to the default, and caps filters at `FILTER_MAX`.
- **Required filters** are put back by a completion step in the same change, so Reset or a cleared chip never drops one.
- **Batches.** A change touching several parts of the query is one `batch` action, emitted once: one URL write, one load, one history entry.
- **Navigations are a `replace`, not an action.** Back, Forward, a link or a pasted URL enters as one guarded `replace` of the whole state, because it must work in Edit mode (Back discards drafts) and set the layout too, where every action is refused.
- **Followers load on demand.** Each follower calls the application only while something reads it (`subscribeOnDemand`), aborts the request it replaces, and stops a microtask after its last reader leaves, so a layout switch does not abort and re-ask a page.
- **Rows.** `RowStore` loads cursor pages; a refused page keeps the rows it had. A server grid's summaries wait for its first page (`settled`).
- **Groups.** `GroupStore` loads the first level's headers, then one level per expanded parent, and a row store per open leaf; `toGroupLayout` and `resolveGroupMore` decide what an open group shows, in core. `BoardStore` reads every lane's first page in one `laneRows` request and every lane's count in one `laneCounts` request; each lane then pages alone.
- **Summaries.** Count and totals are one resource type. `LabelStore` gathers unknown lookup values over one microtask and asks `options` once per field.
- **Saved views** are a name, a query string and column state; applying one is a push. Names are unique per grid ignoring case, and the applied view reads Modified once the grid differs.
- **Preset views** are the def's `views`: an id, a label and the query's own filters, Match any, sort (else `defaultSort`) and search, because an agent writes a grid's offering as data, and views injected through `ViewPersistence` would be per-user, renamable and deletable. `validateGridDef` refuses one as `invalid_view` by the URL reader's rule against what the def offers; a preset the source cannot answer is left out of the list.
- **A preset is read-only.** It is never saved, renamed, deleted or saved over; "Save current view as" from one makes a saved view. Applying one is a push in the current layout and leaves the columns alone, and it reads Modified only when the query differs, because layout and column state belong to each user.
- **The applied view** is `{ type: "preset" | "saved", id }`, so a preset never matches a saved `view-N`. On load and after Back or Forward it is the first preset, then saved view, the query matches, or none.
- **No preset counts.** Presets show no row counts and none is hidden when empty, because that is one count request per preset (N+1); a preset adds no request.

## 4. React

### Provider

- `FilterGridProvider` takes the def, `rows` or `server`, and optional `scope`, `pageSize`, `defaultLayout`, `editLimit`, `editable`, `urlPrefix`, `queryString`, `initialPage`, `columnPersistence`, `viewPersistence`, `sidebarPersistence`, `rowPanelPersistence`, `messages`, `link`, `locale`, `currency`, `timeZone` and `nonce`. It builds the stores once; `DataGrid` builds its `GroupStore` and `StatusBoard` its `BoardStore` while mounted. `StaticFilterGridProvider` leaves the URL alone and follows its `queryString`.
- **Layout default.** `?layout=` wins; else `defaultLayout` (default `table`), which the URL omits. A saved view is written against `table`. An `edit=1` link opens the table, the one layout Edit mode runs on.
- **Outside changes.** `refresh()`, `patchRows(rows)` and `removeRows(keys)` tell the grid about rows changed elsewhere; a grouped table or a board reloads instead of patching. In Edit mode they wait and one refresh runs when it ends, because refusing would lose the change and applying it would move rows under drafts.
- A dropped row that was selected clears the selection. A held memory source takes its own writes through `writeRows` and `deleteRows`.
- **URL sync.** The provider reads the URL itself on the History and Navigation APIs, with no router adapter. The store is the only writer: a push at once, a replace throttled to 250 ms. A grid owns only its own keys; `urlPrefix` namespaces two grids on a page. It answers an entry change in a microtask, never inside the history call that changed the entry: a router may make that call from a React insertion effect, where a write or a store update is an error. A waiting replace moves to a new entry at once and starts a fresh interval, is dropped by Back or Forward, and gives way to another writer's replace of the grid's keys; a router's replace that echoes the grid's last write changes nothing, so it neither undoes the throttle nor restores an older state.
- **Server render.** The store starts from `queryString` and `initialPage`, so the server and the hydrating client render the same. A page whose grid follows the URL reads `searchParams` and hands the query string to the provider inside its `Suspense`; the static shell keeps the header and skeleton, and a link with filters paints them on the first frame. It never reads a cookie or header.
- **Search history.** A typing run is one history entry: the first applied search pushes, later ones replace. The run ends on Enter, blur, a layout or Edit-mode change, or any other action. A clear pushes, so Back can return to the search.
- **Persistence.** Column state, saved views, the sidebar's open state and the row panel's width persist through the application's persistence, by default local storage keyed `filter-grid:<id>:<part>`. Default local storage is read synchronously when the stores are built, so a client navigation renders the saved layout at once.
- **Saved layout before paint.** The layout parts on default storage (columns, sidebar, row panel) follow Preferences before paint. While the server snapshot is in force, the provider renders one inline script, the same text for every grid, that reads its grid's entries and sets per-grid CSS variables on `:root` (`--fg-<id>-<key>-<w|o|s|pin|p|d|b|h|g>` and `--fg-<id>--<cols|pinned|sidebar|row-panel>`, with any character of `<id>` or `<key>` outside `[a-zA-Z0-9-]` escaped). The script is `createPersistedLayout`'s own source, the same rules the stores use, so the two never disagree; that is why it references nothing outside itself. The static HTML carries every field, hidden ones included, each styled `var(--…, default)`, with CSS `order` for position, so the static shell and the first paint cost one small script and a few hundred bytes of styles, and no request is read. Hydration renders the same defaults, then switches to the real state in a layout effect, before paint, after which DOM, tab and screen-reader order follow the saved order. A part the application persists itself is not covered. Under a content security policy the provider's `nonce` lands on the script; in development the grid warns once when the page's scripts carry a nonce and the provider got none.
- **Layout before paint.** A static page renders without the address, so `FilterGridProvider`'s script also reads its grid's own layout key (`getLayoutUrlName`, prefix included) from `location.search`. When the layout it names (the default when it names none) is not the one the server rendered, it sets `--fg-<id>--<frame|pending|switch|sort>`: each layout's frame is `display: none`, the `LayoutSwitch` is `visibility: hidden`, and a `LoadingDots` placeholder shows in the frame's place; the Sort button is `display: none` too when the address names a board in its manual order, judged on the server's query, so only a guess until hydration. The provider clears them in its layout effect right after it reads the address, before paint. The script renders whenever a grid's address or a layout part is its own; `StaticFilterGridProvider`'s address is the application's. CSS cannot match a per-grid attribute name, which is why these are per-grid variables read by inline styles, like the saved layout's.

### Components

- Each component exists once and reads its grid from the provider; its props are presentation and the application's callbacks. Built entirely on UI SDK, with no native `<select>` or date input and no table library.
- **A component owns its behaviour and its frame.** What it draws for a row or inside a container is the application's: it takes a component (`card`, `body`) or children, and draws a default built from the def when given none. Its props carry only state, callbacks and small options. `FilterBar` with children draws only them; `FilterSidebarLayout`'s `panel` fills the sidebar and its phone drawer, built from `FilterSidebarHeader` and `FilterSidebarSections`, while the frame keeps the open state, the drawer and the edit lock, and holds which filters show for its parts.
- **Unavailable controls** stay focusable as read-only and carry their reason as a description.
- **Refusals** show where the result would be. A refused rows request is one alert in the grid's status; the previous rows stay dimmed, and the count and totals go blank.
- **Filters.** `FieldFilter` is one control per filter def: a head row (label, operator menu, actions) then the value editor. Which filters are offered, shown and seeded, and how inputs normalize, is core's (`listOfferedFilters`, `listShownFilters`, `seedGridFilter`, …); React only renders it.
- **Seeds.** A seed uses the def's operator, else the first allowed one whose value holds the initial values whole, not the control's usual operator, because initial values are written for an equality. No initial values seed nothing, so Add filter never starts on "is blank".
- **Choice lists.** A choice filter is a checklist without counts, searchable past `CHOICE_SEARCH_FROM` options, with a Clear action that removes the filter while values are ticked. A filter's lists, the checklist and a date filter's periods, drop UI SDK's listbox border, padding and background (`fg-choice-list`, `fg-periods`) in the popover, which already draws a border round the control, and in the sidebar and drawer, whose sections divide the filters, because UI SDK has no borderless listbox variant; a `FieldFilter` an application places elsewhere keeps the listbox look. A lookup's combobox list keeps its border: it floats in its own layer past the popover's edge.
- **Lookups load on open.** A lookup filter asks `options` when its list first opens, then as the user types, because options never opened are requests no one reads.
- **The table.** `DataGrid` is a compound (`Root`, `Toolbar`, `Status`, `ColumnsMenu`, `Selection`, `Body`, `Totals`) over one virtual list. Cells render as plain elements under a row part; an application's cell comes from `cells`, never the def. A group header draws its value with the grouped field's cell, as AG Grid does, given a row that holds only that field, beside its toggle because a cell may hold a link; the toggle keeps the text label as its name, and a group the source labels keeps its text.
- **Manual-order handle.** It sits at the start of the first visible column's cell, before the value, as AG Grid's row drag does; the table has no column of its own for it. Pressed under another sort, it switches to manual order and loads one first page; it never pages on to find the row. It shows on the row under the pointer or when it has keyboard focus, and always without hover; while a row moves only that row's handle shows. The row being moved lifts (shadow, primary outline and tint) and moves live, so it is its own drop marker. Like any link or button inside a cell, its presses, keys and double clicks are its own and never reach the sheet's cell handling. Before hydration the default first column's cell carries the handle and every other cell an empty box of its size, and the layout script's `g` variable shows only the saved first column's, so a saved column order paints without a shift; that costs the static shell one small empty element a cell and the first paint nothing.
- **Selection** is core's `SelectionStore` for every layout. Everything matching is selected as the query, never as ids.
- **List and board.** `CardList` fits one to four cards per row, and the server-rendered `PagedList` fills its row with cards of at least 16rem; `PagedList` loads its next page when its Load more link comes within half a screen of the viewport's bottom, one page per settled page until the screen is filled, and never while a page has failed; the link stays in the HTML as the no-script next page and the retry; in the table and `CardList`, which load on scroll, a later page that fails shows its message with a Load more button that asks for that page again; `maxColumns` caps the cards per row in both; `CardList`, `StatusBoard` and `PagedList` take a `card` that replaces the card body and renders `title`: the row's open element, or in the paged list, which opens no row, the title value as the heading. The library keeps the card's frame, check, actions, focus and moves. `StatusBoard` holds lanes with drag and keyboard moves and a count per lane; each lane's virtualizer measures its cards, so a card is as tall as its content, and a drag drops in the slot nearest the dragged card's middle, taken from where the pointer grabbed it and the card's own height, with the other cards read as if it were lifted out, so a drop does not depend on where the dragged card sits mid-drag and pointing at a neighbour's middle takes its place. The board places a pointer drag itself after UI SDK's transfer does, because the transfer reads live boxes that include the dragged card and has no option for its drop slot.
- **Selection shares the line above the rows.** In every layout the selection bar and the line directly above the rows share one stacked cell (`SelectionCell`, `fg-selection-cell`): the table's toolbar (`DataGrid.Selection` goes inside `DataGrid.Toolbar` as a direct child, which the toolbar lifts out of its row), the list's status line and the board's help line. The one not in use is `visibility: hidden`, so the cell is always as tall as the taller of the two and selecting or clearing never moves the rows. With a selection the bar wins; a board's move error shows again when it clears.
- **Board drags.** The whole card is the drag handle, its title included: a press on the title that moves past UI SDK's 3 px threshold drags, one that lifts first is a click that opens the row. The check and the row actions button never start a drag. Card text is `user-select: none` and the card refuses native drags, so a drag never selects text or drags a link.
- **Closed lanes.** While a card moves, by pointer or keyboard, each lane the transitions refuse it carries `data-closed` and is dimmed; its own lane is never closed. The lanes keep their list role and name.
- **Layout switch.** `LayoutSwitch`'s `onLayoutChange` reports only a layout the user picks there, so Back, a shared link or a saved view never overwrites a remembered layout.
- **Row open and actions** work alike on all three layouts: Enter opens, Shift+F10 or the menu key opens actions, one Menu per layout.

### Look and feel

Kikstart's grid UI is the bar this UI is measured against.

- **Two filter views, one control per type.** A pill bar (data grids) and a sidebar (browsing) show the same filters with the same control per type; the header's filter popover uses them too.
- **Pill bar.** Each pinned filter is a pill, muted while empty; a pill opens a popover with the control and its operator menu, applying at once. "+ Add filter" (F) lists the hidden filters. Beside a sidebar it shows only the active filters.
- **Pill look.** A pill is one rounded `fg-pill` holding two UI SDK buttons stripped of border and background, because UI SDK has no borderless button variant; colours come from `--ui-*` tokens. A pill names its operator only where it is not the field's plain one.
- **Row panel header.** Edit is the header's one outlined button, because it is the one action that changes data. Previous and next (`fg-row-panel-steps`) and expand and close (`fg-row-panel-window`) are two packed groups of `fg-row-panel-icon` buttons, stripped of border and background as the pill's are, because UI SDK has no borderless button variant; they stay visible, never revealed on hover, since touch has no hover.
- **Sidebar.** About 16rem at the start edge, pushing the content over; a drawer below 48rem. Its open state is remembered on desktop only; the drawer starts closed. Drawer and panel stay mounted together, so crossing the breakpoint never remounts the content.
- **Controls.** `slider`, `toggle` and `switch` each write one operator (`CONTROL_OPS`); `validateGridDef` refuses a control its field cannot take. Slider bounds come from the def in display units, not from the data, so no source needs a range function.
- **Typing.** A typed value and the search apply 400 ms after typing stops, at once on Enter, and a cleared search at once.
- **Clear all** (`clearFilters`) clears filters and Match any only, showing only while it would change something. Match all/any shows only with two or more filters or while on.
- **Sort is one button.** Its menu lists the def's `sorts`, each once per direction; picking one replaces the whole sort. Further sort columns come from the header. "Default sort" shows only while the sort differs. The list and board sort by one field. On the board the Sort button is absent while core's `isBoardOrderFixed` says the lanes read in the def's manual order, since the query's sort has no effect there.
- **Group is one button,** table only, reading "Group: Status › Channel"; None, the def's `groups`, then "Then by", one level per unused group field. The header menu's "Group by {column}" replaces the first level.
- **Group rows are rows of cells.** A leading Group column holds the chevron, label and count, indented inline per level so any depth reads, sticky while scrolling sideways; each total's sum (only the sum) sits in its own column, as in the totals footer. The toggle is a plain `fg-group-toggle` button, stripped as the pill's are.
- **Column floors.** A column is never narrower than its header label or a shown sum: core estimates a floor the server can draw, the grid measures a larger one after load, and resizing stops at it. The estimate stays a floor after measuring, because a column narrowing after hydration shifts the page.
- **The column header.** A click cycles ascending, descending, default; Shift-click adds a sort. A filter icon shows only while filtered. The ⋮ menu holds the sort, filter, group, pin and hide items the def allows.
- **View names wrap.** The Views trigger and each view's apply button (`fg-saved-views-trigger`, `fg-saved-view-apply`) drop UI SDK's fixed height and `nowrap` so a long view name wraps at its spaces, because UI SDK has no wrapping button variant and a clipped name cannot be read.
- **Loading is three pulsing dots.** Every wait (first rows, the next page in the status line, a group's rows, the board's lanes, the row panel) shows `LoadingDots`, a `fg-loading` element with `role="status"` and the message as its accessible name, never visible text; it holds still under reduced motion. UI SDK has no spinner, and a placeholder that mimics rows has to be kept matching every layout.
- **The status line shows only what the visitor waits for or must act on:** a load error, the next page loading, a refused reorder. The rows and pages loaded, the selection, the active cell and the range are hidden `data-status` elements with `data-value`, never text, because a production page carries no readout about the grid.
- **Layout variables in the stylesheet.** `aside.fg-sidebar` reads `--fg-sidebar-display` and `.fg-row-panel-slot` sets UI SDK's `--resizable-panel-size` from `--fg-row-panel-width`, so the saved sidebar and panel width hold before hydration.
- **Toolbar triggers.** The toolbar renders both the sidebar's panel and drawer triggers and CSS shows one, so hydration never swaps the button under focus. `ColumnsMenu` renders only in the table layout.

## Editing

- Editing changes nothing the query can express; it loads only in Edit mode, behind `./edit`, and a read entry point never reaches an edit module.
- Edit mode (`edit=1`) runs only on the table, never grouped, and only with `editable` fields and `saveEdits`; every query control is then unavailable (`edit_mode`) and only a navigation moves the query.
- **One save step.** Core's `saveDrafts` sends the drafts, marks refusals and conflicts, patches the saved rows and reloads the summaries for both the grid's Edit mode and the row panel, so the two never disagree on a save.
- **Drafts until Save,** not a save per cell, because typing never waits on the network, Cancel is clean and conflicts are checked once. Save sends every draft in one `saveEdits` call, all or nothing, and patches the answered rows in.
- A cell edit is `{ id, field, value, expected }`; a conflict answers `current` and offers Keep mine and Take theirs, for one cell or all.
- `validateCellValue`, `EDIT_CHECKS` and `normalizeCellEdits` sit in core and run in the browser and in every source; a malformed save or more than `editLimit` cells refuses the whole save.
- Only `text` has an editor (`EDITOR_TYPES`); other fields are read-only and say why when edited. The key and the manual-order field are never editable; the lane field is editable where listed, under the lane step check.
- `resolveEditAvailability` is the one rule, and one mode state feeds the button, the bar and the grid.
- Leaving Edit mode, moving the query or grouping discards the drafts and says how many; a link to another page asks first; closing the tab gets the browser's warning.
- Typed numbers use the locale's decimal mark and accept a group mark only before a full group, so `1,5` in English is refused.
- Every key follows Excel, Google Sheets or Airtable; ranges, Ctrl+A and paste stop at the last loaded row.
- The editors are built one at a time, each approved by the user in the running demo before the next.

**Still to build**, in order:

1. The edit bar, Save, Cancel and the unsaved-changes prompt, refined.
2. The look of read-only cells.
3. Keys and text editing, refined, with long text.
4. The other editors: number and money, Yes/No, single option, several options, lookup, then date and date-time.
5. Copy, cut and paste.
6. Range edits: fill down and right, Ctrl+Enter, Delete.

## Row panel

- `RowPanel` and `RowPanelLayout` show one row beside any layout, view-only. The open row is `row=` in the URL, never part of a saved view; in the table the panel follows the active row. Placing `RowPanel` is the switch; while mounted it takes over row open.
- **`RowPanel` stays view-only** for a grid whose changes come through the application's own form, opened from the panel's footer; `EditableRowPanel` is the opt-in.
- The def's `panel` sections pick the fields of the default body (`invalid_panel_field`); values draw through `cells`. An application's `body` replaces the sections, built from `RowPanelField`s, each the field's label and value, or its editor in an editable panel; the header, notes and footer stay the library's.
- The panel takes the row from the loaded rows, and only when it isn't loaded reads it once through `row(key, signal)`. `row` is its own function, because a key filter on `rows` would need every def to offer the key as a filter.
- A row the query no longer matches stays, marked as not in these results; a missing one reads as not found.
- F6 moves between the grid and the panel; Escape closes it. Under 720px of container the panel covers the grid.
- **Editing one row.** Placing `EditableRowPanel` (`./edit`, the same props) instead of `RowPanel` is the switch, so the def stays plain data. Its Edit button shows when a panel field is editable by the grid's rules (`isFieldEditable`), in every layout and while grouped; core's `createRowEdit` runs it, loaded as the `edit/panel/` chunk on the first press.
- Editors are UI SDK form components (`Field`, `Input`), not the grid's cell editors, because a panel field is a labelled form field. Read-only fields show a lock with their reason.
- Drafts are saved with one `saveEdits` through `saveDrafts`; Ctrl+Enter saves. Escape drops a field's typing, then cancels, asking first when there are drafts. Conflicts and refusals show on the field, with Keep mine and Take theirs.
- **Never alongside Edit mode.** The grid's Edit mode hides the panel and keeps its row; while the panel holds drafts the grid's Edit button is unavailable. One editor at a time, because two draft sets could save over each other.
- While the panel holds drafts it keeps its row: Previous, Next, Close and a row open ask first (Keep editing, Discard, Save), and the active cell moving in the grid does not move it. A navigation that changes the open row or turns on Edit mode discards the drafts and says how many. Panel editing is not in the URL.
- **Row links.** A layout's `rowHref` makes each row's open target a link, drawn with the provider's `link` component: the application's router link (`next/link`'s `Link`), default a plain `<a>`, so the library imports no router. It is read from the current props, like `messages`. The application's link prefetches on intent or not at all, never on entering the viewport, so a page of rows sends no request per row. A mounted `RowPanel` takes the plain click; a modified click follows the link.

## Sources

Core decides each rule below and every source carries it out; the conformance cases run through memory in unit tests and through SQL and the Data API in `test:db`.

- **Text order:** Unicode code point (`pg_c_utf8`), not ICU, because the browser's and the server's ICU versions differ.
- **Blanks in a sort:** last ascending, first descending; empty text is ordinary text. A list field never sorts.
- **Case:** Unicode simple lowercase (`foldCase`), as ILIKE under `pg_c_utf8`.
- **Time:** one zone per grid (`resolveTimeZone`), passed to literal filters, formatting and edit text; the sources never see a zone. Instants compare to the microsecond; export writes UTC.
- **Wire form:** one per value type, converted in core (`toWireRow`); ids are lowercase UUIDs.
- **Paging:** keyset after the last row's sort tuple, the key last, in every source with one cursor form.
- **Groups and totals:** one blank bucket (null or empty text); a total is the exact decimal sum.
- **Lanes:** one grouped `laneCounts` aggregate for all lanes and one `laneRows` read for every lane's first page.
- **Options:** ordered by label then value, matched by `foldCase`; known values resolve in one lookup per field.
- **Export:** the Export button calls the grid's `export` with the visible columns and shows a refusal; it never downloads by itself. A client grid's memory source builds the whole filtered result in those columns and downloads it in the browser, refusing past `EXPORT_CEILING` with `export_too_large`. A server grid's export is the application's, since its scale (streaming, a queue, a cap) is the application's knowledge; neither ready-made source supplies one. The CSV is UTF-8 with a BOM, CRLF, every text cell quoted, and a cell that starts like a formula led by an apostrophe; core's CSV encoding is there for an application's own file.
- **Limits:** core constants every source applies (`PAGE_LIMIT_MAX`, `GROUP_LIMIT`, `OPTION_LIMIT`, `FILTER_MAX`, `DEFAULT_EDIT_LIMIT`, `MOVE_WRITES_MAX`). No source takes its own. `EXPORT_CEILING` is the memory source's alone, which may lower it, never raise it.
- **Too expensive** is the database's statement timeout on every path; both ready-made sources refuse `57014` as `query_timeout` and keep no index list. A write that breaks a foreign key (`23503`) is refused as `not_an_option`, so a lookup the database checks refuses an unknown value. A public role is bounded by its timeout and the API's row cap, not by caps in the browser.
- **Write checks** (`MOVE_CHECKS`, `EDIT_CHECKS`) are data in core: memory evaluates them, the SQL package prints them into its statements and into the database functions a PostgREST source calls.
- **Moves** check their anchor and neighbour but write only rows that change, lock rows in key order, and are refused as `move_conflict` when stale.
- **Write permissions:** a lane step is allowed when `transitions` holds it, any step without transitions; the SQL source's one `edit.authorize` hook sees every write.
- **PostgREST's gaps** are met in the source or the schema: sortable text columns declared `COLLATE pg_c_utf8`, a `*` in a text match refused as `unsupported_character`, a field labelled by another column needing a lookup relation (`no_option_lookup`), and moves only through the application's function.
- Sources hold each filter to its field's filter type; the user's query is held to `def.filters` and `FILTER_MAX` before a scope joins it.

## Cross-cutting

- **Localization.** Core emits codes and params, never sentences; `./messages` holds the ICU catalogue (`en.json`) and the formatters. `formatMessage` looks a key up in the application's maps, then English, then returns the key, and never throws. A money field's own `currency` wins over the provider's. A number in an `errors.*` message goes through `#`, `{n, number}` or a plural.
- **Right to left.** Logical properties, `insetInlineStart`, and every message, count and value inside `<bdi>`.
- **Theming.** The library reads the application's `--ui-*` tokens and defines none. The small-screen layout is opt-in (`container: fg-layout / inline-size`); the filter drawer fills the screen under 40rem.
- **Scale.** A client grid filters its whole array on every change, fine to a few thousand rows; a server grid costs what its functions cost.
- **React.** The package is compiled with the React Compiler and ships no `useMemo`. React unit tests render statically; what sits behind a popup, click or focus is tested in Playwright.

## Not planned

- An ORM integration, auth or permissions in the sources (the application's functions enforce them).
- Page numbers and pagination controls (the grid scrolls); Excel and PDF export, selected-ids or grouped export.
- Row forms and dialogs (`onRowOpen` and `rowActions` are the seam); editing in the row panel, the list or the lanes.
- Formulas, user-defined columns, adding or deleting rows, several separate ranges, a fill handle, editing every matching row.
- Pinned rows (the totals row and group rows cover them), master/detail (the row panel covers it), pivoting and tree data.
- Four or more group levels, reorder inside a group, select-everything in a grouped grid.
- Full-text or vector search, case-insensitive equality, mixed currencies in one field, translations beyond English.
