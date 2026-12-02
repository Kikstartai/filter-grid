# filter-grid features

What filter-grid does, by area. Every feature here is **Have** unless it is marked **Planned**. Two features are planned: live updates, deferred for now, and the other editors.

A server grid always declares its indexes, and they are the one declaration of what it can filter and sort: filters and sorts are offered only on indexed fields. `enforceIndexes` on the def decides how far they reach:

- **Enforced (the default):** an operator or sort is available only when a declared index answers it, read from the `OPERATORS` table, and the server refuses the rest. Match any, the search, grouping, Exact count, totals and facets are unavailable, each with its reason.
- **Not enforced (`enforceIndexes: false`):** an indexed field offers every operator of its filter type, negations included, and Match any, the search, grouping, Exact count, totals and facets are available, computed live.

A client grid holds its rows in memory and declares no indexes: every field takes every operator and sort, as if enforcement were off on every field.

## Data

- **Server grid.** Rows come from Postgres a page at a time.
- **Client grid.** Up to a few thousand rows held in the browser; every field filters and sorts, in any combination.
- **One def per grid.** The fields, indexes, sort, totals and limits are written once as plain data, and each package reads its own part.
- **Row key.** Any field can identify the row (`id` by default); selection, moves, reorder and paging all read it.
- **Field types.** id, text, enum, integer, decimal, money, boolean, date, datetime and array.
- **Options and lookups.** A choice field takes its values from options, or from a lookup that loads them from the server as you type.
- **Count.** How many rows match, counted up to a cap and shown as "10 000+", with an Exact count button when indexes are not enforced.
- **Totals.** Sums of chosen number fields over every matching row, live; unavailable with its reason while indexes are enforced.
- **Facets.** Each value of a field with options, with its count and sums under the other filters, live; unavailable while indexes are enforced.
- **Grouping.** Group the grid by a choice or text field, up to 200 groups, with live counts and sums; unavailable while indexes are enforced, where grouping is a future addition.
- **Two-level grouping.** Group by two fields, such as Status then Channel; both levels are one live read.
- **Averages.** Every total also shows its average, the sum over the row count, in the totals row and in every group header; money stays money.
- **Scope.** The application can fix filters the user neither sees nor removes (a folder, the Bin), applied to every read.
- **Live updates. Planned, deferred.** An optional change feed on the data source, by polling or server-sent events as the application chooses, that patches the loaded rows and refreshes the counts; it matters most for lanes several people use at once.

## Querying and filtering

- **One filter per field.** Pick an operator, then a value editor that fits it: a list, a number, a date, text, a pair or a period.
- **Operators by filter type.** Text: equals, contains, starts with, ends with and their negations. Numbers and dates: comparisons, between, not between. Choices: any of, none of. Arrays: any of, all of, none of. Optional fields add blank and not blank.
- **Several values.** Any of takes up to 20 values per field (or the field's own cap).
- **Blank in a list.** "Glen or nobody" is one filter.
- **Date periods.** Today, Yesterday, Last 7 days, Last 30 days, This month, Last month and This year, in the viewer's time zone, sent as a range; while indexes are enforced it is available wherever a range is.
- **None of on fixed values.** On a field with a fixed list of options, "Status is none of Cancelled" is sent as "Status is any of New, Open, Shipped", which an index can answer. The URL keeps "none of Cancelled", so an option the application adds later is included.
- **Several filters.** A field can carry more than one filter, up to 20 per query.
- **Match all or Match any.** A toggle; unavailable while indexes are enforced.
- **Which index answers which operator.** While indexes are enforced, equality, any of, blank and not blank need a btree index that filters the field; equality and ranges also take a sort index the field leads; contains, starts with and ends with need the field's own trigram index; any of and all of on an array need its own array index. Negations need indexes not enforced. Whichever way it is set, only a field an index names gets a filter.
- **Per field, not per combination.** A filter answered by one index and a sort answered by another are both available.
- **Negations.** Not equals, not between, not contains and none of keep blank cells.
- **Unavailable, never hidden.** A filter the current query cannot use stays visible, disabled, with its reason, such as "No index answers not equals on Status." The keyboard reaches it and a screen reader reads the reason.
- **Filter bar and sidebar.** The bar sits above the grid; the sidebar is a drawer on either side that keeps the grid usable, shows each reason as text and has a reset.
- **Header filters.** Each column's header opens its field's filter in a popover.
- **Add filter.** A menu over the fields the source can filter adds and removes filter controls at runtime; the layout's `fields` is the starting list, removing a control clears its filter, and an active filter keeps its control.
- **The layout picks the filters.** One grid can show three filters in its bar and eight in its sidebar.
- **Chips.** Each filter and the sort read as a sentence; remove one value, one filter, the sort or everything.
- **Facet panel.** Click a value to filter by it, with its count beside it.
- **Lookup picker.** A combobox with chips that loads its options from the server.
- **Operator changes keep the value.** Between 5 and 9 turned into greater than keeps greater than 5.
- **The server agrees.** It refuses a filter on a field no index names, and while indexes are enforced any query they do not answer, with the reason's code, so a typed URL cannot run one.

## Search

- **Search box.** A case-insensitive match of 3 to 80 characters across the fields the def names.
- **With filters and sorts.** Combines with any filter and keeps the grid's order and keyset paging.
- **Indexes not enforced only.** While indexes are enforced the search box is unavailable, with its reason.

## Sorting

- **Header sort.** Click an indexed column to sort by it; while indexes are enforced, only on a sort index's sort columns.
- **Up to three columns.** Shift+click adds a column, turns it, then removes it; the header shows the direction and the column's place.
- **Sort control.** A sort select with Then by and a direction button per column, plus a sort chip.
- **Composite orders.** While indexes are enforced a then-by follows an order an index declares, every column one way; when they are not, any further indexed column runs, each its own way.
- **Default order.** One to three columns; Reset and every fallback return to it.
- **Stable paging.** The row key breaks ties, so pages never skip or repeat a row.
- **Manual order.** Sort by the order users drag rows into (see Rows).

## Layouts

- **Layout switch.** Table, list and board over one query state, kept in the URL.

### Grid

- **Endless scroll.** Rows render virtualised and the next page loads as you scroll, by an index; a deep page is as fast as the first.
- **Keyboard cells.** Arrows, Home, End and Page keys move between cells; Shift selects a range; copy puts it on the clipboard as tab-separated text, even across rows out of view.
- **Totals row.** A sticky row at the foot of the grid shows each total under its column.
- **Group rows.** Group headers, the rows of open groups and a Load more per group share the one scrolling list; a closed group loads nothing. A second level is indented under its parent, and each level opens and closes on its own.
- **Status.** Shows the rows loaded and in how many pages, and any load error in place.
- **Rearrangeable parts.** The toolbar, status, columns menu, selection bar, body and totals can be placed by the application.

### Card list

- **Cards.** A title, a badge and the other fields, each drawn by its cell.
- **Fits the width.** One to four cards per row by the list's own width (from 640, 1024 and 1440 px), capped by a maximum per row.
- **Endless scroll.** Rows of cards render virtualised and page like the grid.
- **Same row features as the grid.** Select cards with Shift to extend, the selection bar with bulk actions and select everything matching, open a card by its title or Enter, and the row actions menu by its button or the menu key.

### Lanes

- **One lane per value.** Each value of the lane field is a lane with its own paged, virtualised list of cards and its own count, exact when indexes are not enforced and capped while they are.
- **Move a card.** Drag it, or move it by keyboard, to another lane; it moves at once, is saved through the application's hook and goes back if refused.
- **Allowed moves.** The application's transitions decide which lanes a card may go to; the others are skipped.
- **Order within a lane.** On a grid with a manual order, drag a card, or move it by keyboard, to its place in the lane; the place is written by the application's reorder callback, and a move into another lane goes through its change callback first. When the rows changed under a move, both lanes reload and say so.
- **Same row features as the grid.** Selection across lanes with the selection bar and bulk actions, open a card, and the row actions menu.
- **Filters apply.** A filter applies to every lane, and a filter on the lane field shows only the chosen lanes.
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

- **Edit mode.** An Edit button on the grid view turns it on; it is in the URL (`edit=1`) and never in a saved view. It is allowed only when the source declares editable fields.
- **Drafts.** Edits stay in the browser until Save. A changed cell is marked; typing the old value back removes the draft. Nothing goes to the network while typing.
- **Save and Cancel.** Save sends every draft in one request and the server writes all of them or none. Cancel drops them. Both leave Edit mode with the same cell selected.
- **The view holds still.** While drafts exist the rows keep their places and the count, totals and facets keep their values; a row that no longer matches the filters is marked. After Save they reload.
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
- **Bounded and streamed.** Up to 50,000 rows by default, counted first and sent in pages by an index; over the limit the button is unavailable with its reason.
- **Spreadsheet-safe.** Cells that look like formulas are neutralised; options export as labels and money in whole units; UTF-8 with a byte order mark.
- **Client grid.** Exports from memory with no limit.

## State

- **Shareable URL.** Filters, Match any, search, sort, group, layout and position are in the URL.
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
- **Compact layout.** An opt-in compact layout under 40rem; the filter drawer fills a phone screen.

## Server and storage

- **One handler.** A fetch-standard request handler that runs under Next.js, Hono, Bun or a Worker.
- **Routes.** Page, count, total, facets, groups, limits and export built in; lookup options, lane transitions, lane moves and manual order through the application's callbacks, and cell edits with the `edit` option.
- **Any database driver.** The application passes in the function that runs SQL; `createPgExecutor(pool)` in `./pg` is that function for `pg`.
- **Def validation.** A def is checked against Postgres's rules.
- **Refusals before SQL.** A filter on a field no index names, and while indexes are enforced any query they do not answer, is refused with its reason's code before any SQL exists; values are always bound parameters.
- **Moves are the application's.** The library writes no move SQL: the application's callbacks change a lane and place a row.
- **Limits per grid.** Page size 200 (at most 1,000), count cap 10,000, export 50,000 and edit 500 by default, each set on the def and read by the browser.
- **Cancelled requests.** A request the browser drops cancels its statement.

## Performance

- **Keyset paging.** No offsets anywhere, so a deep page costs what the first does.
- **One interaction, a few reads.** One page, one capped count, and, with indexes not enforced, one statement for every total.
- **The application's choice.** While indexes are enforced every request is one the declared indexes answer; when they are not, exact counts, totals, facets and groups cost what the database charges, and a database role `statement_timeout` is the application's backstop.
- **Virtualised everywhere.** The grid, the card list and every lane render only what is in view.
- **Only what is shown.** The count, totals and facets load only when something shows them, and a new query cancels the old request.

## Glossary

- **Plain data.** Just keys and values, with no code, so an agent can easily generate it and check it against the allowed values. A def is plain data.
- **Options.** A fixed list of `{ value, label }` pairs written into the def.
- **Lookup.** Names a column in the same row that holds each value's label, for a list too long to write into the def.
- **Facet.** A filter with its counts.
- **Totals.** Sums of chosen number fields over the rows that match.
- **Allowed.** What the grid's fields can express at all: every operator a field's filter type takes, every sortable column, the search when the def names its fields. Fixed per grid and field.
- **Available.** Allowed, and usable by the current query right now.
- **Unavailable.** Allowed, but not usable right now, such as a negation on a grid that enforces its indexes. Its control stays visible, disabled, with its reason.
