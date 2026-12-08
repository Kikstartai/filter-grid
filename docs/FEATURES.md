# filter-grid features

What filter-grid does for a user, one sentence per feature, in the order AG Grid's documentation lists its features. The README holds the usage and the decisions, and `docs/DESIGN.md` the design.

### Row data: client and server

A client grid is handed its rows and does everything in the browser; a server grid calls the application's functions a page at a time, offers a feature only when its function is supplied, and shows a refusal as a message where the result would have been.

### Column definitions

One plain-data def per grid names the fields and their types (text, choices, numbers, money, dates, lists), the row key, and which fields filter, sort, group, total and search.

### Column sizing, moving and pinning

Users resize, reorder, hide and pin columns with the mouse or the keyboard, pinned columns stay in view as the grid scrolls sideways, and the arrangement is remembered per grid.

### Column menu

Each column header has a menu to sort, filter, group by, pin or hide its column, and the Columns menu shows, hides and pins every column in one place.

### Row sorting

Click a header or use the Sort button to sort by up to three columns, and Default sort returns to the def's order.

### Filtering

Each field filters with the operators that fit its type (contains, between, any of, blank, date periods such as Last 7 days), several filters combine with Match all or Match any, and the application can add a hidden scope, such as a folder or the Bin, to every read.

### Filter UI

Filters show as a pill bar above the grid or a sidebar beside it (a drawer on phones), with a control fitted to each type, "+ Add filter" for the extra ones, a facet panel listing values with their counts, and lookups that load their options as you type.

### Quick filter (search)

One search box finds the rows whose chosen fields match every word typed, together with any filter and sort.

### Row grouping and aggregation

Group the table by up to three fields, each group row showing its count and sums, with a totals row of live sums at the foot of the grid.

### Layouts (table, list, board)

The same query shows as a table, a list of cards that fits its width, or a board with a lane per value, picked from one switch and kept in the URL.

### Row dragging

Drag a row or card, or move it by keyboard, to keep your own order or to move a card to a lane the application allows, and a refused move goes back with its reason.

### Row selection

Select rows or cards with checkboxes and Shift, or everything matching the query, and act on them with the application's bulk actions in the selection bar.

### Row actions and context menu

A row opens through a link or the application's callback, and its actions menu opens from its button, a right click or the menu key.

### Row panel

Opening a row shows its fields in a view-only panel beside the grid that follows the arrow keys in the table, steps with Previous and Next, expands or resizes, keeps the row in the URL, and covers the grid on a phone.

### Cell editing

Edit mode lets users change text cells like a spreadsheet, holding drafts in the browser until one Save writes them all, with undo, a check on each value and a warning when someone else changed the cell.

### Cell rendering and tooltips

Values are formatted by type in the user's locale, choices can show as coloured badges, the application can draw any field its own way, and a cut-off cell shows its whole value in a tooltip.

### Status bar

The table reports the rows loaded and any load error, and the count of matching rows sits wherever the application places it.

### CSV export

Export downloads the whole filtered, sorted result in the visible columns as a spreadsheet-safe CSV file, not just the rows loaded.

### Grid state and saved views

Filters, search, sort, grouping, layout and the open row live in the URL, so a link shares the grid as it is and Back undoes the last change, and users can save, rename and reapply named views.

### Keyboard navigation and accessibility

Every cell, menu, move and resize works from the keyboard, a range of cells copies as tab-separated text, and controls are labelled for screen readers, an unavailable one saying why.

### Localisation and RTL

Every sentence comes from one replaceable message catalogue with English built in, numbers, money and dates follow the application's locale and currency, and the grid mirrors on a right-to-left page.

### Theming

The grid takes its look from UI SDK's design tokens, so dark mode and a restyle come from repointing them, with stable `qg-` classes for anything more.

## Planned

- **Live updates**, deferred: an optional change feed, by polling or server-sent events, that patches the loaded rows and refreshes the counts.
- **The other editors**: number, money, Yes/No, options, lookup, date and long text, with copy, cut, paste and range edits (see [Editing in `DESIGN.md`](DESIGN.md#editing)).

## Not planned

- **Pinned rows**: the table's fixed totals row and the group rows already give the summary rows they are used for (decided 2026-12-08).
- **Pivoting and tree data**: neither fits a grid whose job is finding rows.
- **Excel export**: the CSV opens in every spreadsheet.
- **Master/detail**: the row panel shows a row's details beside the grid.
- **Pagination controls**: the grid scrolls endlessly, loading the next page as you go.
