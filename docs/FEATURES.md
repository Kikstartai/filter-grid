# filter-grid features

What filter-grid does, by area. Every feature here is **Have** unless it is marked **Planned**. Two features are planned: live updates, deferred for now, and the other editors.

The library owns no data access. A client grid is given rows and does everything in memory; a server grid is given the application's functions and calls them. A feature whose function the application leaves out has no control, and a function that refuses a request reaches the user as a message after it.

## Data

- **Server grid.** Rows come a page at a time from the application's `rows` function; count, totals, facets, options, groups, export, edits and moves each light up when their function is supplied.
- **Refusals.** Any function may refuse with a code and params; the user reads its message where the result would be. A refused rows request is one alert: the rows already shown stay, dimmed, and the count, totals, facet counts and load status go blank.
- **Client grid.** Up to a few thousand rows held in the browser; every filter and sort the def offers works, in any combination.
- **One def per grid.** The fields, filters, sorts, default sort, lane, totals and search fields are written once as plain data.
- **Row key.** Any field can identify the row (`id` by default); selection, moves, reorder and paging all read it.
- **Field types.** id, text, enum, integer, decimal, money, boolean, date, datetime and array.
- **Options and lookups.** A choice field takes its values from options, or from a lookup that loads them through the application's `options` function as you type.
- **Count.** How many rows match, as the application's count function answers it; the ready-made sources count exactly.
- **Totals.** Sums of chosen number fields over every matching row, live.
- **Facets.** Each value of a field with options, with its count and sums under the other filters, live; a list field's values filter but are never counted. Only the fields a panel shows are counted.
- **Grouping.** Group the grid by a choice or text field the def's `groups` lists, up to 200 groups, with live counts and sums; a server grid counts, orders and keeps the largest groups in the database.
- **Two-level grouping.** Group by two fields, such as Status then Channel; the first level is one live read, and expanding a group reads its second level in one request.
- **Averages.** Every total also shows its average, the sum over the row count, in the totals row and in every group header; money stays money.
- **Scope.** The application can fix filters the user neither sees nor removes (a folder, the Bin), applied to every read.
- **Live updates. Planned, deferred.** An optional change feed on the data source, by polling or server-sent events as the application chooses, that patches the loaded rows and refreshes the counts; it matters most for lanes several people use at once.

## Querying and filtering

- **One filter per field.** Pick an operator, then a value editor that fits it: a list, a number, a date, text, a pair or a period.
- **Operators by filter type.** Text: equals, contains, starts with, ends with and their negations. Numbers and dates: comparisons, between, not between. Choices: any of, none of. Arrays: any of, all of, none of. Optional fields add blank and not blank (an array field, blank only).
- **Several values.** Any of takes up to 20 values per field (or the field's own cap).
- **Blank in a list.** "Glen or nobody" is one filter.
- **Date periods.** Today, Yesterday, Last 7 days, Last 30 days, This month, Last month and This year, in the grid's time zone (the application's `timeZone`, else the viewer's), sent to the application as a range.
- **None of on fixed values.** On a field with a fixed list of options, "Status is none of Cancelled" is sent as "Status is any of New, Open, Shipped". The URL keeps "none of Cancelled", so an option the application adds later is included.
- **Several filters.** A field can carry more than one filter, up to 20 per query.
- **Match all or Match any.** A toggle; withdrawn under a scope.
- **Negations.** Not equals, not between, not contains and none of keep blank cells.
- **Unavailable, never hidden.** A control the browser knows cannot apply now (a fourth sort column, anything in Edit mode) stays visible, disabled, with its reason; the keyboard reaches it and a screen reader reads the reason.
- **Filter defs.** The def's `filters` (a field key, or `{ field, label?, control?, operator?, parked?, required?, initialValues?, min?, max?, step? }`) decide which filters the pill bar, the sidebar and its phone drawer offer, in order; a fixed `operator` drops the operator menu.
- **Pill bar and sidebar.** The pill bar sits above the grid; the sidebar sits beside it at the start edge, or is a drawer from the start edge below 48rem, with a collapsible section per filter, each with ✕ to clear it.
- **Header filters.** A field in the def's `filters` opens its filter from its header, in a popover.
- **"+ Add filter".** Lists the filter defs marked `parked`; picking one shows its control, removing a control clears its filter, and an active filter keeps its control.
- **Pills.** Each active filter reads as a sentence; ✕ removes one, and Clear all removes every filter and leaves the sort.
- **Facet panel.** Click a value to filter by it, with its count beside it (none on a list field).
- **Lookup picker.** A combobox with chips that loads its options through the application.
- **Operator changes keep the value.** Between 5 and 9 turned into greater than keeps greater than 5.
- **A URL the def cannot hold falls back.** An unknown field, an operator its filter type does not take, or a bad value is rewritten to the default query.

## Search

- **Search box.** 3 to 80 characters, split into words; a row matches when every word is in one of the fields the def names, in any order: contained, ignoring case, in a text or choice field, or equal to a number field.
- **With filters and sorts.** Combines with any filter and keeps the grid's order.

## Sorting

- **Header sort.** Click a column the def's `sorts` names to sort by it.
- **Up to three columns.** Shift+click adds a column, turns it, then removes it; the header shows the direction and the column's place.
- **Sort button.** Lists each field in the def's `sorts` in both directions; picking one sorts by it alone. With several columns sorted it lists them, each removable, and Default sort returns to the def's default sort.
- **Default order.** One to three columns; Reset and every fallback return to it.
- **Stable order.** Core always adds the row key as the last sort column, so ties break the same way in every source (`listOrderKeys`).
- **Manual order.** Sort by the order users drag rows into (see Rows).

## Layouts

- **Layout switch.** Table, list and board over one query state, kept in the URL.

### Table

- **Endless scroll.** Rows render virtualised and the next page loads as you scroll.
- **Keyboard cells.** Arrows, Home, End and Page keys move between cells; Shift selects a range; copy puts it on the clipboard as tab-separated text, even across rows out of view.
- **Totals row.** A sticky row at the foot of the grid shows each total under its column.
- **Group rows.** Group headers, the rows of open groups and a Load more per group share the one scrolling list; a closed group loads nothing. A second level is indented under its parent, and each level opens and closes on its own.
- **Status.** Shows the rows loaded and in how many pages, and any load error in place.
- **Rearrangeable parts.** The toolbar, status, columns menu, selection bar, body and totals can be placed by the application.

### List

- **Cards.** A title, a badge and the other fields, each drawn by its cell.
- **Fits the width.** One to four cards per row by the list's own width (from 640, 1024 and 1440 px), capped by a maximum per row.
- **Endless scroll.** Rows of cards render virtualised and page like the grid.
- **Same row features as the grid.** Select cards with Shift to extend, the selection bar with bulk actions and select everything matching, open a card by its title or Enter, and the row actions menu by its button or the menu key.

### Board

- **One lane per value.** Each value of the lane field is a lane with its own paged, virtualised list of cards and its own count when the application supplies `laneCounts`; one request reads every lane's first cards (`laneRows`) and one counts every lane.
- **Move a card.** Drag it, or move it by keyboard, to another lane; it moves at once, is saved through the application's hook and goes back if refused.
- **Allowed moves.** The application's transitions decide which lanes a card may go to; the others are skipped.
- **Order within a lane.** On a grid with a manual order, drag a card, or move it by keyboard, to its place in the lane; the place is written by the application's reorder callback, and a move into another lane goes through its change callback first. When the rows changed under a move, both lanes reload and say so.
- **Same row features as the grid.** Selection across lanes with the selection bar and bulk actions, open a card, and the row actions menu.
- **Filters apply.** A filter applies to every lane, and a filter on the lane field shows only the chosen lanes.
- **Everything follows.** After a move the grid's rows, the count, the totals and the facets refresh.

## Columns

- **Columns menu.** Show, hide and pin columns.
- **Header menu.** Each column's menu pins or hides it; a field in the def's `sorts` has a menu that sorts it either way and adds it to or removes it from the sort, and a field in the def's `filters` opens its filter.
- **Quiet headers.** A header's controls show on hover or focus, stay visible while the column is sorted or filtered, and always show on touch screens.
- **Reorder.** Drag a header, or move it by keyboard.
- **Resize.** Drag a header's edge, or use the arrow keys on it (10 px, 50 px with Shift), between 60 and 600 px.
- **Pinned and sticky.** Pinned columns stay in view as you scroll sideways, and the header stays at the top.
- **Saved layout.** Order, widths, visibility and pins are saved per grid, in local storage by default or wherever the application keeps them.
- **Def hints.** A field can start with a width, pinned, hidden or wrapping its text.

## Rows

- **Open a row.** A link (middle click opens a new tab) or a callback; Enter on any cell opens its row.
- **Row actions.** A menu per row, opened by its button, Shift+F10, the menu key or a right click, which opens it at the pointer.
- **Manual order.** Drag a row by its handle, or move it by keyboard, to keep your own order, filtered or not; a move writes the moved row, or a small window of rows when there is no room between its neighbours, never a renumbering of every row.
- **Switch to manual order.** Under another sort the handle switches the sort and keeps that row in view; it is unavailable with its reason while grouped.
- **Row numbers.** A "#" column numbering the rows in the current order.
- **Variable heights.** Rows with wrapped text keep their own measured height.

## Cells

- **Formatted by type.** Money with its currency, dates, date and time, Yes or No, and numbers in the locale; a number that names a row, such as an order number, has no thousands separator.
- **Badges.** A value's label in a coloured badge: neutral, info, success, warning or danger.
- **Lists.** An array shows its first three items and "+2" for the rest.
- **Links.** A link cell opens only web, mail, phone or same-site addresses; anything else shows as text.
- **Custom cells.** The application can draw any field its own way, in the grid and on cards, through a `cells` map kept apart from the def, so the def stays plain data the server shares.
- **Full value on demand.** A cell whose text is cut off shows its whole value in a tooltip on hover or keyboard focus; a cell that fits shows none.
- **Plain-data look.** Badges and tones are plain data in the def.

## Editing

Text cells edit today. The design, the keys and the plan for the other editors are in [`EDITING.md`](EDITING.md).

- **Edit mode.** An Edit button on the table layout turns it on; it is in the URL (`edit=1`) and never in a saved view. It is allowed only when the provider names `editable` fields and the grid can save.
- **Drafts.** Edits stay in the browser until Save. A changed cell is marked; typing the old value back removes the draft. Nothing goes to the network while typing.
- **Save and Cancel.** Save sends every draft in one call and the application writes all of them or none. Cancel drops them. Both leave Edit mode with the same cell selected.
- **The layout holds still.** While drafts exist the rows keep their places and the count, totals and facets keep their values; a row that no longer matches the filters is marked. After Save the saved rows are patched in and the count, totals and facets reload.
- **Unsaved changes.** The query controls are unavailable while editing. Back or Forward leaves Edit mode and discards the drafts with a notice, a link to another page asks first (Save, Discard or Keep editing), and closing the tab gets the browser's warning.
- **Conflicts.** Each edit carries the value the user saw. A cell changed elsewhere since it loaded writes nothing and shows the value it now holds, with Keep mine and Take theirs.
- **Spreadsheet keys.** Typing replaces, Enter or F2 edits in place, Tab and Enter save and move, Escape cancels, Delete clears, Ctrl+Z and Ctrl+Y undo and redo, Ctrl+S saves, F6 reaches the edit bar.
- **Read-only cells.** They are muted, their header carries a lock, Tab skips them, and typing on one says why.
- **Invalid cells.** A value that fails the field's check is kept and marked with its reason, and Save is unavailable until it is fixed.
- **Bounded.** One save holds at most `editLimit` cells, 500 by default.
- **No lag.** A script measures typing, starting an edit and moving on, at normal speed and at 4x slowdown; its report is committed.
- **Opt-in.** Editing ships behind `./edit` entry points; a grid that only reads never loads it.
- **The other editors. Planned.** Number, money, Yes/No, options, lookup, date and long text, with copy, cut, paste and range edits.

## Selection and actions

- **Select rows.** A checkbox per row, Shift to extend, and select all loaded.
- **Select everything matching.** Selects the query rather than ids, with its count, at no extra request.
- **Selection bar.** Holds the application's bulk actions; a new query clears the selection.

## Export

- **CSV export.** The whole filtered, sorted result in the visible columns and their order, not just the loaded rows.
- **The application's file.** A server grid's `export` function answers the CSV; the demo's sends up to 10,000 rows in one count and one read, and refuses more with a message.
- **Spreadsheet-safe.** Cells that look like formulas are neutralised; options export as labels and money in whole units; UTF-8 with a byte order mark.
- **Client grid.** Exports from memory with no limit.

## State

- **Shareable URL.** Filters, Match any, search, sort, group, layout and position are in the URL.
- **Back and Forward.** Step through deliberate changes; a run of typing in the search is one entry, however often the typing pauses, so Back never lands on a half-typed word.
- **Safe URLs.** A URL the def cannot hold is rewritten to the default query.
- **Two grids on a page.** Each takes its own URL prefix.
- **No URL.** A grid can start from a fixed query string and leave the address bar alone.
- **Column persistence.** Column layout is saved apart from the URL (see Columns).
- **Saved views.** Save the filters, Match, search, sort, group, layout and column layout under a name; apply, rename or delete a view, and see when the applied one is Modified, with Save over to keep the change.
- **Views per grid.** Names are unique per grid, ignoring case; views are kept in local storage by default or wherever the application keeps them.
- **Applying is a normal change.** It goes through the URL with a history entry, so Back returns to the state before it; a view the def cannot hold falls back like any URL.

## Localization, right-to-left and accessibility

- **One messages object.** Every sentence and label a user reads comes from it; English is built in and any message can be replaced.
- **Locale.** Counts, sums, money, dates, plurals and lists are formatted in the application's locale.
- **Currency.** Set by the application, or per money field; never assumed.
- **Codes, not English.** Core and the application's functions send codes, and the application adds its own codes' messages.
- **Right to left.** Follows the page's direction: layout, pinned columns, resize and drag mirror, and every value keeps its own order.
- **Keyboard throughout.** Cells, ranges, menus, row and column reorder, lane moves and resize all work from the keyboard.
- **Labelled controls.** Row buttons are named for their row, resize handles are separators, and an unavailable control gives its reason.

## Theming

- **Tokens.** Follows UI SDK's design tokens and defines none of its own; a restyle is mostly repointing tokens.
- **Dark mode.** Follows the system, or the application's choice of light or dark, with nothing from the packages.
- **Easy overrides.** Stable `qg-` classes and state attributes, with no specificity, so any rule of the application's wins.
- **Compact layout.** An opt-in compact layout under 40rem; the filter drawer fills a phone screen.

## The demo's server grids

The orders grid in the demo is the reference for a server grid, and the storefront for a server-rendered one. Both use the library's ready-made sources; the database rules are the demo's.

- **The orders grid reads the Neon Data API.** `createPostgrestSource` reads the `orders_grid` view from the browser with a short anonymous token the demo signs; the API checks it against the demo's JWKS.
- **The database decides what the browser may do.** The anonymous role reads the grid's views, their lookups and the two conformance tables the database tests read through the API, and calls one security-definer move function, generated from the orders def by the SQL package, which refuses a lane the transitions do not allow with `transition_refused`.
- **The storefront works without script.** Its first page is read on the server with `createSqlSource` under a read-only role and rendered as HTML with a `rel="next"` link; with script, Load more and the category facets fetch `/api/storefront/rows` and `/api/storefront/facets` by GET from the same SQL source, sending the query in the URL format. A query the SQL source refuses answers 400 with its problem; a timeout answers 504.
- **A statement timeout.** A statement the database cancels is refused as `query_timeout` on both sources, while a request the browser drops is cancelled quietly. Every filter and sort the def offers runs; the timeout, not an index list, says what is too expensive.
- **Keyset everywhere.** Every source pages by the sort columns and the key, with one cursor form, core's (see `docs/SOURCES.md`).

## Performance

- **Rows first.** On a server grid the count, totals and facets wait for the first page of a new query before they ask, so a full-table summary never slows the rows.
- **One interaction, a few reads.** One page, and the count, totals and facets only when something shows them.
- **The application's cost.** A server grid costs what its functions cost; the demo bounds its own with the database's statement timeout.
- **Virtualised everywhere.** The grid, the card list and every lane render only what is in view.
- **Only what is shown.** The count, totals and facets load only when something shows them, and a new query cancels the old request.

## Glossary

- **Plain data.** Just keys and values, with no code, so an agent can easily generate it and check it against the allowed values. A def is plain data.
- **Options.** A fixed list of `{ value, label }` pairs written into the def.
- **Lookup.** Names a column in the same row that holds each value's label, for a list too long to write into the def.
- **Facet.** A filter with its counts.
- **Totals.** Sums of chosen number fields over the rows that match.
- **Allowed.** What the def can express at all: every operator a field's filter type takes, every column as a sort, the search when the def names its fields. Fixed per grid.
- **Available.** Allowed, and usable by the current query right now.
- **Unavailable.** Allowed, but not usable right now, such as a fourth sort column. Its control stays visible, disabled, with its reason.
- **Refused.** Asked of the application, which answered with a code instead of a result; the user reads its message after the request.
