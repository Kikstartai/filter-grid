# The row panel

A view-only panel that opens beside the grid for one row, like a reading pane. The idea comes from the Signalt table (`github.com/Codehagen/Table`): a row click opens a sheet on the right with the row's values. Its feature is taken; its architecture is not, because it holds an in-memory array.

**Settled, not built.** This is Phase 1 of the earlier draft, cut to the panel. Named sorts, preset views, header slots, filled counts, the wider row actions and the empty state are out of scope here; they come back as their own designs.

## Outstanding

The single record of what is left. Each item is one commit, checked before the next.

1. Kikstart: the outcome in `C:\dev\kikstart\docs\FILTER-GRID-MIGRATION.md`.

## Decisions

- **View-only.** The panel shows a row and never edits it. An agent rolling out a new entity writes a def and gets every layout and the panel, with no forms. Changes come through the application's own AI connector, never the library's. Where a form is really needed, the application opens its own from a button in the panel's footer.
- **No write path of its own.** After an outside change the grid catches up through the provider's `refresh()`, `patchRows(rows)` and `removeRows(keys)`; the panel reads the open row from the row store like any other part, so it catches up with them.
- **Turned on by placing the component.** A grid has a panel when the application renders `RowPanel` inside its provider; there is no setting. Reason: today a grid with no `onRowOpen` has rows that don't open, and opening a panel by default would change every grid that uses none of this. The library composes: the panel sits beside the grid as the filter sidebar does, and placing it is the switch. Kikstart's wrapper places it once, so every grid gets it from its def alone.
- **One component each, reading the provider.** `RowPanel` and `RowPanelLayout` exist once under `src/ui` and read the open row, the active row and their persistence from the provider, as `FilterSidebar` and `FilterSidebarLayout` do. The draft's base and bound pair was rejected: AGENTS.md has each component exist once and read its grid from the provider, and a custom panel builds on core's stores and `useRowPanel` instead.
- **`RowPanel` wraps, `RowPanelLayout` lays out.** `RowPanel` takes the panel's options (`titleField`, `cells`, `footer`) and registers itself; `RowPanelLayout` inside it puts its children and the panel side by side. Reason: the sidebar is composed the same way, and a layout that had to find the panel among its children would inspect their types.
- **The def picks and groups the fields.** `BaseGridDef.panel` is an optional list of sections, each `{ label?, fields }`, the one place that says what the panel shows, in its order, as `sorts` and `groups` are. Absent, the panel shows every field of the def in one section, hidden fields included. Reason: an agent writes plain data and no code. A key naming no field, or repeated, is refused by `validateGridDef` (`invalid_panel_field`).
- **Values are drawn by the layout's cells.** A value shows as the field's cell in the `cells` map passed to `RowPanel` draws it, otherwise formatted as the grid formats it. A special value (Kikstart's credentials QR code) is a cell, and its field can be hidden in the table and still show in the panel.
- **No body function.** Neither of the draft's options (an application body that replaces the default, or sits above it) is built. Reason: every case Kikstart has is the def plus cells, and adding one later breaks nothing. The footer slot stays, for the application's buttons.
- **One row by key is a grid function of its own.** `row(key, signal)` answers one row or null, optional like every function but `rows`. Reusing `rows` with a filter on the key was rejected: an application checks every query against the def's filters (the demo's storefront route does), so a key filter would be refused unless every def offered the key as a filter, and a separate function tells the application it is reading one row, not listing.
- **Transports.** A read is never a server action. The PostgREST source reads the row from the browser, one GET to the Data API (the orders grid). The SQL source runs on the server behind the application's GET route (the storefront's `GET /api/storefront/row?key=`).
- **Scope.** `withScope` reads the row, then tests it against the scope with the source's row match; a row outside the scope answers null.
- **One read, only when needed.** The panel reads by key only when the open row isn't among the loaded rows (a reload, a link). Following never reads: the active row is loaded. A change of open row aborts the read. Without a mounted panel nothing is read. The open-row store follows the row store's own changes (a patch from any save or move, a reload), so a row read by key stays current without each write path telling it; wiring a call into every write path was rejected after Edit mode's save was found to miss it.

## Behaviour

### Opening and closing

- While a `RowPanel` is mounted, every layout's one row-open path opens the panel: a click on the row's title, or Enter on a cell. The application's `onRowOpen` runs instead only when no panel is mounted.
- A grid with `rowHref` keeps its link: a plain click opens the panel, a middle click or Ctrl+click opens the link in a new tab.
- A click on any other cell selects the cell, as today.
- **Close** in the header closes it. **Escape** closes it when focus is in the panel and no popup inside it is open.

### Following

- In the table, while the panel is open, it shows the active row. The arrow keys, Page Up, Page Down and a click on a cell move the active cell, and the panel changes to that row at once, with no loading state.
- **Previous** and **Next** in the header step one loaded row and scroll it into view; they are unavailable at the first and last loaded row.
- The open row is marked in the grid.
- Group headers and Load more rows aren't rows: the panel keeps its row while one is active.
- The list and the board open the panel on a click; following by keys there is not in this phase.

### Expand, collapse and resize

- **Expand** in the header switches the panel from its normal width (420 px) to a wide one (720 px), and then reads **Collapse**, which switches back.
- A handle between the grid and the panel resizes it by drag or by the arrow keys, from 320 px to 70% of the container. It is UI SDK's Resizable, made flush inline (no panel padding, no group border or minimum height): its own look frames the group and pads each panel by 16 px, which would take 32 px from every width the panel sets and inset the grid. This is layout the panel cannot work without, so it stays inline, as AGENTS.md has such layout do, and `styles.css` still never restyles the component.
- The width and the expanded state persist per grid through `rowPanelPersistence`, a provider prop the application may supply; the default is local storage keyed by the def's `id`, as the sidebar's is.
- Under 720 px of container the panel covers the grid, Expand is hidden, and Close returns to the grid at the same row. The grid's side of the layout is its own stacking context (`isolation: isolate`), so the covering panel sits above the grid's sticky header and pinned columns whatever their `z-index`.

### The open row

- The open row's key is on the query store, the one writer of the URL, as `row=<key>` under the grid's `urlPrefix`. A reload or a shared link opens the same row. It is never part of a saved view.
- Opening pushes a history entry, so Back closes the panel. Following replaces it.
- A row that isn't loaded is read by key when the source has `row`; meanwhile the panel shows its loading state.
- **The row no longer matches** the query (tested with the source's row match): the panel keeps it and says "Not in these results". Previous and Next are unavailable.
- **The row is gone**, outside the scope, or not loaded on a source without `row`: the panel says "This row wasn't found", with Close.

### Content

- **The header:** the row's title (`titleField`, as on `CardList`; the first panel field when absent), Previous, Next, Expand or Collapse, and Close.
- **The body:** the def's panel sections, each a heading when it has a label, then a label and a value per field. It scrolls on its own in UI SDK's Scroll Area.
- **The footer:** `footer`, a function of the row, shown only when passed.

### Focus and screen readers

- Opening leaves focus in the grid, so the arrow keys keep moving rows.
- **F6** and **Shift+F6** move focus between the grid and the panel.
- Closing from the panel returns focus to the open row's cell.
- The panel is an `aside` named by its title. Opening and closing are announced politely; following isn't, since the grid announces the active cell.

### In Edit mode

- Enter edits, so the panel opens by the row's title.
- The panel shows the row as saved; drafts stay in the grid. Reason: the panel is view-only and reads the row store, which a draft doesn't touch until it saves.

## Layers

- **Core:**
  - `GridFunctions.row?: (key, signal) => Answer<GridRow | null>`, `row` in `GRID_FEATURES`, and `DataSource.fetchRow(key, signal)`, which `createGridSource` wraps like the others.
  - `buildRowQuery(def, key)`, a query object `{ where }` of the key's equality, which each source carries out.
  - The memory source's `row`; `withScope` testing the answer against its scope.
  - The open row on the query store (`getOpenRow`, `setOpenRow(key, historyWrite)`) and `row` in the URL codec; never in `encodeViewState`.
  - `createRowPanelStore(persistence)`: the width and the expanded state, and whether a panel is mounted.
  - `BaseGridDef.panel`, `invalid_panel_field`, and `listPanelSections(def)`.
- **Sources:** the SQL source's `row` prints `WHERE key = $1 LIMIT 1`; the PostgREST source's `.eq(key, value).limit(1)`. The conformance cases hold all three alike: a key, the same key with a leading zero, a key no row holds and a key that cannot be one. A key that cannot be one matches no row rather than refusing, so a hand-typed link reads as not found.
- **React:**
  - `RowPanel` (`titleField?`, `cells?`, `footer?`, children) and `RowPanelLayout` (children), under `src/ui`.
  - The provider takes `rowPanelPersistence`; `useRowPanel` for a custom panel. Core's `createOpenRowStore` resolves the open row: from the loaded rows when it is among them, otherwise one read by key, asked again only when a row that was loaded leaves them.
  - The table reports its active row as it moves, through a new sheet option.
  - Every sentence in core's `messages/en.json`.
- **Demo:** the orders grid opens a panel with two sections and a footer button; the storefront gains `GET /api/storefront/row`.

Built on UI SDK: Resizable, Scroll Area, Button and Tooltip. No Drawer: it is modal and drags from a screen edge, and the panel is neither.

## Testing

- **Unit:** `fetchRow` on the memory source and under `withScope`; the open row in the URL codec and the query store's history writes; `invalid_panel_field`; `listPanelSections`; the panel's states in React.
- **Database:** `row` through the SQL and PostgREST sources in `test:db`, by the conformance cases, and the storefront's row route.
- **Unchanged:** a grid with no panel passes every existing test untouched.
- **Lag,** on the production build by the lag script (`lag/row-panel-lag.spec.ts`), at the 95th percentile and normal CPU: following (an arrow key to the panel showing the row) at most 5 ms over the same arrow key with no panel; opening at most 50 ms; no frame over 50 ms while opening, following, expanding or resizing. The 4x figures are reported, not graded. Reason: the first marks were absolute (16 ms following, 50 ms at 4x), but on the orders grid the arrow key alone measured 17 ms at normal CPU and about 90 ms at 4x, so they graded the grid, not the panel; the panel's own cost is the difference.

### Journeys

Each is a Playwright test with real input, and is driven by hand in the demo following `/verify`.

1. Click a row's title. The panel opens beside the grid with that row's title and its sections, the row is marked, and the URL holds its key.
2. Press Down three times. The panel shows each row in turn, and focus never leaves the grid.
3. Press Expand. The panel is wide and the button reads Collapse. Reload: still wide, same row.
4. Drag the handle, then use the arrow keys on it. The panel resizes within its limits and the grid's columns stay aligned.
5. Press F6, then Escape. The panel closes and focus is on the row's cell. Open again and press Back: the panel closes.
6. Open a row, then add a filter that removes it. The panel keeps the row and says "Not in these results".
7. Open the page with a `row` key far past the first page. The panel shows that row.
8. Open the page with a `row` key that doesn't exist. The panel says the row wasn't found.
9. At phone width, open a row. The panel covers the grid, and Close returns to the same row.

## Out of scope

- Editing in the panel, and forms of any sort.
- An application body in the panel; tabs and sections as library components beyond the def's sections.
- Following by keys in the list and the board.
- A panel for one cell.
- Phases 2–4 of the earlier draft: named sorts, preset views, header slots, filled counts, row actions that know their target, the empty state, the columns count and touch row height.
