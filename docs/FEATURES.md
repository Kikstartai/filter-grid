# query-grid features

What query-grid does, by area. Every feature here is **Have** unless it is marked **Planned**. Two features are planned, and both are deferred for now.

Where it matters, a feature says how it stays fast on a very large table:

- **by an index**: a declared index answers it at any table size.
- **over the narrowed set**: it runs over the rows the indexed filters leave, and only when those are at most `narrowLimit` (100,000 by default).
- **from the aggregate**: it is read from the small aggregate table.

A client grid holds its rows in memory and takes every feature with no limit.

## Data and aggregation

- **Server grid.** Rows come from Postgres a page at a time, and the grid allows only what its indexes answer.
- **Client grid.** Up to a few thousand rows held in the browser; every field filters and sorts, in any combination.
- **One def per grid.** The fields, indexes, sort, aggregation and totals are written once as plain data, and each package reads its own part.
- **Stored defs.** A def kept as JSON in a database is checked and rebuilt from known keys before it is used.
- **Row key.** Any field can identify the row (`id` by default); selection, moves, reorder and paging all read it.
- **Field types.** id, text, enum, integer, decimal, money, boolean, date, datetime and array.
- **Options and lookups.** A choice field takes its values from options, or from a lookup that loads them from the server as you type.
- **Count.** How many rows match: exact from the aggregate, otherwise counted up to a cap and shown as "10 000+", with an Exact count button.
- **Totals.** Sums of chosen number fields over the matching rows: from the aggregate when it can, otherwise summed live up to the cap, otherwise it says why not.
- **Facets.** Each value of an aggregated field with its count and sums under the other filters, from the aggregate; shown only while the counts are exact.
- **Grouping.** Group the grid by one field. By an aggregated field the headers' counts and sums come from the aggregate; by any other field they run over the narrowed set, up to 200 groups.
- **Two-level grouping.** Group by two aggregated fields, such as Status then Channel; the nested headers' counts and sums are one read of the aggregate at any size. Under a filter the aggregate cannot answer, the second level is unavailable with its reason.
- **Averages.** Every total also shows its average, the sum over the row count, in the totals row and in every group header; money stays money.
- **Scope.** The application can fix filters the user neither sees nor removes (a folder, the Bin), applied to every read.
- **Live updates. Planned, deferred.** An optional change feed on the data source, by polling or server-sent events as the application chooses, that patches the loaded rows and refreshes the counts; it matters most for lanes several people use at once.

## Querying and filtering

- **One filter per field.** Pick an operator, then a value editor that fits it: a list, a number, a date, text, a pair or a period.
- **Operators by kind.** Text: equals, contains, starts with, ends with and their negations. Numbers and dates: comparisons, between, not between. Choices: any of, none of. Arrays: any of, all of, none of. Optional fields add blank and not blank.
- **Several values.** Any of takes up to 20 values per field (or the field's own cap), by an index.
- **Blank in a list.** "Glen or nobody" is one filter, by an index.
- **Date periods.** Today, Yesterday, Last 7 days, Last 30 days, This month, Last month and This year, in the viewer's time zone; a range like any other, by an index on the date the grid sorts by.
- **None of on fixed values.** On a field with a fixed list of options, "Status is none of Cancelled" is sent as "Status is any of New, Open, Shipped", which an index answers. The URL keeps "none of Cancelled", so an option the application adds later is included.
- **Several filters.** A field can carry more than one filter, up to 20 per query.
- **Match all or Match any.** A toggle; Match any runs over the narrowed set.
- **Ranges.** A range on the field the grid sorts by is answered by an index; any other range runs over the narrowed set.
- **Negations.** Not equals, not between, not contains and none of keep blank cells, over the narrowed set.
- **Text filters.** Contains, starts with and ends with of three characters or more on a field with its own text index keep the grid's order and paging under a time budget; otherwise they run over the narrowed set.
- **Array filters.** Any of and all of on a field with its own array index run the same way.
- **Unavailable, never hidden.** A filter the current query cannot use stays visible, disabled, with its reason, such as "Narrow by Status first: 620 000 rows".
- **Filter bar and sidebar.** The bar sits above the grid; the sidebar is a drawer on either side that keeps the grid usable, shows each reason as text and has a reset.
- **Header filters.** Each column's header opens its field's filter in a popover.
- **Add filter.** A menu over the fields the source can filter adds and removes filter controls at runtime; the layout's `fields` is the starting list, removing a control clears its filter, and an active filter keeps its control.
- **The layout picks the filters.** One grid can show three filters in its bar and eight in its sidebar.
- **Chips.** Each filter and the sort read as a sentence; remove one value, one filter, the sort or everything.
- **Facet panel.** Click a value to filter by it, with its count beside it.
- **Lookup picker.** A combobox with chips that loads its options from the server.
- **Operator changes keep the value.** Between 5 and 9 turned into greater than keeps greater than 5.
- **The server agrees.** It refuses any query no index or narrowed set answers, so a typed URL cannot run one.

## Search

- **Search box.** A case-insensitive match of 3 to 80 characters across the fields the def names, by a trigram index under a 120 ms budget; a term too broad says so.
- **With filters.** Combines with equality filters an index answers.
- **Results.** Up to 500 rows; when every match arrives, they are sorted in the browser and the sort controls come back.
- **Count and totals.** Capped at the search limit; facets hide while a search is on.

## Sorting

- **Header sort.** Click a column to sort by it, when an index orders it.
- **Up to three columns.** Shift+click adds a column, turns it, then removes it; the header shows the direction and the column's place.
- **Sort control.** A sort select with Then by and a direction button per column, plus a sort chip.
- **Composite orders.** An order an index declares is answered at any size when every column runs one way; any other further column runs over the narrowed set.
- **Default order.** One to three columns; Reset and every fallback return to it.
- **Stable paging.** The row key breaks ties, so pages never skip or repeat a row.
- **Manual order.** Sort by the order users drag rows into (see Rows).

## Views

- **View switch.** Grid, Card list and Lanes over one query state, kept in the URL.

### Grid

- **Endless scroll.** Rows render virtualised and the next page loads as you scroll, by an index; a deep page is as fast as the first.
- **Keyboard cells.** Arrows, Home, End and Page keys move between cells; Shift selects a range; copy puts it on the clipboard as tab-separated text, even across rows out of view.
- **Totals row.** A sticky row at the foot of the grid shows each total under its column.
- **Group rows.** Group headers, the rows of open groups and a Load more per group share the one scrolling list; a closed group loads nothing. A second level is indented under its parent, and each level opens and closes on its own.
- **Status.** Shows the rows loaded and in how many pages, and any load error in place.
- **Rearrangeable parts.** The toolbar, status, columns menu, selection bar, body and totals can be placed by the application.

### Card list

- **Cards.** A title, a badge and the other fields, each drawn by the field's own cell.
- **Fits the width.** One to four cards per row by the list's own width (from 640, 1024 and 1440 px), capped by a maximum per row.
- **Endless scroll.** Rows of cards render virtualised and page like the grid.
- **Same row features as the grid.** Select cards with Shift to extend, the selection bar with bulk actions and select everything matching, open a card by its title or Enter, and the row actions menu by its button or the menu key.

### Lanes

- **One lane per value.** Each value of the lane field is a lane with its own paged, virtualised list of cards; its count comes from the aggregate.
- **Move a card.** Drag it, or move it by keyboard, to another lane; it moves at once, is saved through the application's hook and goes back if refused.
- **Allowed moves.** The application's transitions decide which lanes a card may go to; the others are skipped.
- **Order within a lane.** On a grid with a manual order, drag a card, or move it by keyboard, to its place in the lane; a move into another lane goes through the application's move hook, then writes the place, by an index on the lane and the order at any size. When the rows changed under a move, both lanes reload and say so.
- **Same row features as the grid.** Selection across lanes with the selection bar and bulk actions, open a card, and the row actions menu.
- **Filters apply.** A filter narrows every lane, and a filter on the lane field shows only the chosen lanes.
- **Everything follows.** After a move the grid's rows, the count, the totals and the facets refresh.

## Columns

- **Columns menu.** Show, hide and pin columns.
- **Header menu.** Each column's menu sorts it either way, adds it to or removes it from the sort, pins or hides it, and opens its filter; a sort the data cannot answer now is disabled with its reason.
- **Quiet headers.** A header's controls show on hover or focus, stay visible while the column is sorted or filtered, and always show on touch screens.
- **Reorder.** Drag a header, or move it by keyboard.
- **Resize.** Drag a header's edge, or use the arrow keys on it (10 px, 50 px with Shift), between 60 and 600 px.
- **Pinned and sticky.** Pinned columns stay in view as you scroll sideways, and the header stays at the top.
- **Saved layout.** Order, widths, visibility and pins are saved per grid, in local storage by default or wherever the application keeps them.
- **Def hints.** A field can start with a width, pinned, hidden or wrapping its text.

## Rows

- **Open a row.** A link (middle click opens a new tab) or a callback; Enter on any cell opens its row.
- **Row actions.** A menu per row, opened by its button, Shift+F10, the menu key or a right click, which opens it at the pointer.
- **Manual order.** Drag a row by its handle, or move it by keyboard, to keep your own order, filtered or not; one row is written per move at any size.
- **Switch to manual order.** Under another sort the handle switches the sort and keeps that row in view; it is unavailable with its reason while grouped.
- **Row numbers.** A "#" column numbering the rows in the current view.
- **Variable heights.** Rows with wrapped text keep their own measured height.

## Cells

- **Formatted by type.** Money with its currency, dates, date and time, Yes or No, and numbers in the locale; a number that names a row, such as an order number, has no thousands separator.
- **Badges.** A value's label in a coloured badge: neutral, info, success, warning or danger.
- **Lists.** An array shows its first three items and "+2" for the rest.
- **Links.** A link cell opens only web, mail, phone or same-site addresses; anything else shows as text.
- **Custom cells.** The application can draw any field its own way, in the grid and on cards.
- **Full value on demand.** A cell whose text is cut off shows its whole value in a tooltip on hover or keyboard focus; a cell that fits shows none.
- **Stored look.** Badges and tones are plain data, so a stored def carries them.

## Editing

Text cells edit today. The design, the keys and the plan for the other editors are in [`EDITING.md`](EDITING.md).

- **Edit mode.** An Edit button on the grid view turns it on; it is in the URL (`edit=1`) and never in a saved view. It is allowed only when the source declares editable fields.
- **Drafts.** Edits stay in the browser until Save. A changed cell is marked; typing the old value back removes the draft. Nothing goes to the network while typing.
- **Save and Cancel.** Save sends every draft in one request and the server writes all of them or none. Cancel drops them. Both leave Edit mode with the same cell selected.
- **The view holds still.** While drafts exist the rows keep their places and the count, totals and facets keep their values; a row that no longer matches the filters is marked. After Save they reload.
- **Unsaved changes.** Changing the query, pressing Back or following a link with drafts asks first: Save, Discard or Keep editing. Closing the tab gets the browser's warning.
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
- **Bounded and streamed.** Up to 50,000 rows by default, counted first and sent in pages by an index; over the limit the button is unavailable with its reason.
- **Spreadsheet-safe.** Cells that look like formulas are neutralised; options export as labels and money in whole units; UTF-8 with a byte order mark.
- **Client grid.** Exports from memory with no limit.

## State

- **Shareable URL.** Filters, Match any, search, sort, group, view and position are in the URL.
- **Back and Forward.** Step through deliberate changes; search terms replace the current entry instead of piling up.
- **Safe URLs.** A URL nothing answers is rewritten to the default query.
- **Two grids on a page.** Each takes its own URL prefix.
- **No URL.** A grid can start from a fixed query string and leave the address bar alone.
- **Column persistence.** Column layout is saved apart from the URL (see Columns).
- **Saved views.** Save the filters, Match, search, sort, group, view and column layout under a name; apply, rename or delete a view, and see when the applied one is Modified, with Save over to keep the change.
- **Views per grid.** Names are unique per grid, ignoring case; views are kept in local storage by default or wherever the application keeps them.
- **Applying is a normal change.** It goes through the URL with a history entry, so Back returns to the state before it; a view no index answers falls back like any URL.

## Localization, right-to-left and accessibility

- **One messages object.** Every sentence and label a user reads comes from it; English is built in and any message can be replaced.
- **Locale.** Counts, sums, money, dates, plurals and lists are formatted in the application's locale.
- **Currency.** Set by the application, or per money field; never assumed.
- **Codes, not English.** The server and core send codes, and the application's own errors render through the same messages.
- **Right to left.** Follows the page's direction: layout, pinned columns, resize and drag mirror, and every value keeps its own order.
- **Keyboard throughout.** Cells, ranges, menus, row and column reorder, lane moves and resize all work from the keyboard.
- **Labelled controls.** Row buttons are named for their row, resize handles are separators, and an unavailable control gives its reason.

## Theming

- **Tokens.** Follows UI SDK's design tokens and defines none of its own; a restyle is mostly repointing tokens.
- **Dark mode.** Follows the system, or the application's choice of light or dark, with nothing from the packages.
- **Easy overrides.** Stable `qg-` classes and state attributes, with no specificity, so any rule of the application's wins.
- **Narrow layout.** An opt-in compact layout under 40rem; the filter drawer fills a phone screen.

## Server and storage

- **One handler.** A fetch-standard request handler that runs under Next.js, Hono, Bun or a Worker.
- **Routes.** Page, count, total, facets, groups, narrowed size, limits and export built in; lookup options, lane transitions and lane moves through the application's hooks; manual order for a def that keeps one.
- **Any database driver.** The application passes in the function that runs SQL.
- **Def validation.** A def is checked against Postgres's rules before any migration is written.
- **Refusals before SQL.** A query outside the indexes or the narrowed-set limit is refused with a code before any SQL exists; values are always bound parameters.
- **Generated migration.** One `CREATE INDEX CONCURRENTLY` per declared index, then the aggregate table and its triggers; one migration per table across all its defs.
- **Safe backfill.** The aggregate fills from one snapshot without locking the table for the scan, and resumes from where it stopped.
- **Index check.** Finds the declared indexes a live database is missing.
- **Limits.** Page size 200 (at most 1,000), count cap 10,000, search 500 rows in 120 ms, narrowed set 100,000 and export 50,000; set on the server, read by the browser.
- **Cancelled requests.** A request the browser drops cancels its statement.

## Performance

- **Keyset paging.** No offsets anywhere, so a deep page costs what the first does.
- **One interaction, three reads.** One indexed page, one capped count and one statement for every total.
- **Aggregate reads.** Counts, totals, facets and lane counts read at most 10,000 aggregate rows, whatever the table holds.
- **Bounded narrowed set.** Its cost is one capped count and one pass over at most `narrowLimit` rows, and it does not grow with the table.
- **Virtualised everywhere.** The grid, the card list and every lane render only what is in view.
- **Only what is shown.** The count, totals and facets load only when something shows them, and a new query cancels the old request.
- **Measured.** On 620,000 orders a composite-order page takes about 1 ms, a text filter's page at most 17 ms at p95, and an export at the limit fifty pages of about 3.5 ms each; the README holds the full benchmarks, including 10,000,000 rows.

## Glossary

- **Plain data.** Just keys and values, with no code, so an agent can easily generate it and check it against the allowed values. A def is plain data.
- **Options.** A fixed list of `{ value, label }` pairs written into the def.
- **Lookup.** Names a column in the same row that holds each value's label, for a list too long to write into the def.
- **Facet.** A filter with its counts.
- **Aggregation.** One small table with a row per distinct set of values of the aggregated fields, holding its row count and sums, kept current by triggers; it answers counts, totals and facets exactly at any size.
- **Totals.** Sums of chosen number fields over the rows that match.
- **Narrowed set.** The rows the indexed filters leave; an operation no index answers runs over it only while it holds at most `narrowLimit` rows.
- **Allowed.** What the data can answer at all: on a server grid, what its indexes answer, directly or over a narrowed set; on a client grid, everything. Fixed per grid and field.
- **Available.** Allowed, and usable by the current query right now.
- **Unavailable.** Allowed, but not usable by the current query right now, such as a range over too many rows. Its control stays visible, disabled, with its reason.
