# The row panel

A panel that opens beside the grid for one row, like a reading pane: view-only as `RowPanel`, and editable for that one row as `EditableRowPanel`. The idea comes from the Signalt table (`github.com/Codehagen/Table`): a row click opens a sheet on the right with the row's values. Its feature is taken; its architecture is not, because it holds an in-memory array.

This is Phase 1 of the earlier draft, cut to the panel, plus editing one row (Phase 1b). Named sorts, preset views, header slots, filled counts, the wider row actions and the empty state are out of scope here; they come back as their own designs.

## Outstanding

The single record of what is left. Nothing is left: Phase 1 is built, delivered and noted in Kikstart's migration doc, and editing one row is built.

## Decisions

- **View-only by default, editable by placement.** `RowPanel` shows a row and never edits it; `EditableRowPanel` (React `./edit`, the same props) adds Edit for that one row. There is no `editable` flag on the panel or the def. Reason: placing the component already turns the panel on, `EditableDataGrid` turns the grid's editing on the same way, and read mode must run no editing code. Which fields edit is the provider's `editable` list, plain data, so an agent still writes only the def. The first design kept the panel view-only, with changes through the application's AI connector or its own form from the footer; it was reopened because in the list and the board the panel is the only place a row can edit, and a hand-built form would decide checks and conflicts a second time.
- **No write path of its own.** After an outside change the grid catches up through the provider's `refresh()`, `patchRows(rows)` and `removeRows(keys)`; the panel reads the open row from the row store like any other part, so it catches up with them. The editable panel saves through core's one save step (`saveDrafts`, `edit/save-drafts.ts`), the same step the grid's Save calls, so a saved row is patched into the row store and the panel follows it.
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

### In the grid's Edit mode

- The panel is not shown and a row's title does not open it. The open row stays in the URL, and the panel comes back on the same row when Edit mode ends. Reason: the grid's Edit mode locks the query, and nothing should write the URL while it does; the two kinds of editing never run at once.

## Editing one row

`EditableRowPanel` in place of `RowPanel`. The numbers below are the design's rules; the decisions above and EDITING.md's Decisions point to them.

1. **One save step in core.** `saveDrafts` takes the drafts, the source, the row store, the def and `reloadSummaries`, calls `saveEdits` once, then patches the saved rows and reloads the summaries, or marks each failure and patches each conflict's `current` into the rows. It answers saved with a count, refused with the failures, or failed with a problem. The grid's `saving.ts` keeps only its own concerns (ending the text edit, the unavailable reason, the announcements, the first problem, leaving Edit mode). Reason: AGENTS.md has each rule decided once in core; a copy of the grid's refusal handling would be a second decision.
2. **The switch is placement.** `EditableRowPanel` wraps `RowPanel` and hands it the editing through `RowPanelEditContext` (`ui/row-panel-edit.ts`), null outside editing, as `GridEditContext` does for the grid. `RowPanel` imports no edit code.
3. **Which fields edit:** the grid's rule, through the same functions: the provider's `editable` (the application's fields, only where the source has `saveEdits`, never the key or the manual-order field) and a type in `EDITOR_TYPES` (`isFieldEditable`, `resolveReadOnlyReason`). Every other panel field shows read-only, with a lock whose tip is `resolveReadOnlyReason`'s reason, as the grid's column header shows it. The lane field is never a `text` field, so it has no editor here or in the grid; when it gets one, its options are the lanes `isLaneStepAllowed` allows.
4. **When Edit is offered:** when at least one of the panel's fields edits under rule 3, in every layout (table, list, board) and while grouped. The grid's table-only, ungrouped rule does not apply: in the list and the board the panel is the only place a row edits, and one row needs no locked query.
5. **Never at once.** While the grid's Edit mode is on the panel is hidden (see above); a navigation that turns it on discards the panel's drafts with a notice. While the panel holds drafts, the grid's Edit button is unavailable with "Save or cancel the row panel's changes first."
6. **Drafts, Save and Cancel.** Edit turns the editable fields into inputs. Changes are drafts in a draft store of the panel's own (`createRowEdit`, `edit/row-edit.ts`), for that one row; nothing reaches the network until Save. Save sends one `saveEdits` with every changed field, each carrying `expected`, and on success leaves editing and announces the grid's `edit-saved` count. Cancel drops the drafts and leaves editing. Ctrl+Enter saves. Escape in a field drops that field's typing; with nothing typed, Escape asks before discarding drafts (and leaves at once with none), and never closes the panel. Saving each field as you go was rejected: it contradicts EDITING.md's drafts decision and would give the grid and the panel two save models.
7. **Failures and conflicts.** A refused or invalid field is marked in place with its reason, in the grid's words (`describeDraft`). A conflict shows the value the row now holds, with Keep mine and Take theirs (`ConflictActions`, beside the grid's conflict popover, the same messages). If any field fails nothing is written, as the contract guarantees.
8. **Leaving with drafts.** While the panel holds drafts it stops following the grid's active row, through `RowPanelStore.hold`: Previous, Next, Close and a row's title ask first through `rowPanel.leave`, in UI SDK's Alert Dialog (`UnsavedPrompt`, with Save, Discard and Keep editing). Back and any other navigation that moves the open row discard the drafts with a notice, as EDITING.md's Leaving rule does. Closing the tab gets the browser's warning. Filters may still change: a row that stops matching keeps its drafts and says "Not in these results".
9. **Not in the URL.** Panel editing and its drafts are not in the URL, unlike the grid's `edit=1`. Reason: the grid's Edit mode is a mode of the whole grid that locks the query, while panel editing is transient work on one row. A reload with drafts gets the browser's warning.
10. **Editors.** UI SDK's Field, Field Label, Input and Field Error, sharing `parseCellText` (through `commitDraftText`), `validateCellValue` and `EDITOR_TYPES` with the grid. Only `text` edits, as in the grid. Each input is labelled by its field, and a failure is its description.
11. **Lazy.** The editors, the drafts and the prompt are a lazy chunk of the React `./edit` entry (`edit/panel/`). Edit preloads it on hover and focus and awaits it inside `startTransition`, marked `aria-busy`; a failed fetch is not cached (`createLazyModule`).
12. **Transports and request count.** No new reads: the open row is read as before, from the loaded rows or by `row(key)` (a Data API GET or the application's GET route). The write is the application's `saveEdits`, one request per Save whatever the number of changed fields, then the existing summary reloads. At the 10,000-tenant target this adds no reads and one write per Save, the cost of a grid Save of one row.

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
- **Editing (`./edit`):** core's `saveDrafts`, `createRowEdit` and `RowPanelStore.hold` / `leave`; React's `EditableRowPanel`, `RowPanelEditContext` and the lazy `edit/panel/` chunk.
- **Demo:** the orders grid opens a read-only panel with two sections and a footer button; the storefront gains `GET /api/storefront/row`; `/editing` places `EditableRowPanel`.

Built on UI SDK: Resizable, Scroll Area, Button and Tooltip. No Drawer: it is modal and drags from a screen edge, and the panel is neither.

## Testing

- **Unit:** `fetchRow` on the memory source and under `withScope`; the open row in the URL codec and the query store's history writes; `invalid_panel_field`; `listPanelSections`; the panel's states in React.
- **Database:** `row` through the SQL and PostgREST sources in `test:db`, by the conformance cases, and the storefront's row route.
- **Unchanged:** a grid with no panel passes every existing test untouched.
- **Lag of editing:** following with `EditableRowPanel` mounted but not editing at most 5 ms over the arrow key with no panel; Edit to editors shown at most 50 ms once the chunk is loaded; typing in a panel field within EDITING.md's typing mark; no frame over 50 ms.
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

Editing one row, on `/editing` (`e2e/row-panel-edit.spec.ts`):

1. Open row 1, press Edit, retype the Title as "Hello", Ctrl+Enter: the panel leaves editing showing "Hello", the grid's row shows it, and one save was sent.
2. Edit the Title and press Next: the prompt asks; Keep editing stays with the draft, Discard moves to row 2. With a draft, Down in the grid leaves the panel on its row.
3. With the row changed elsewhere, edit and Save: the field shows the conflict; Keep mine then Save saves.
4. In the list, a card's panel edits and saves; grouped, Edit is still offered.
5. The grid's Edit mode hides the panel and keeps its row, and the panel comes back on Cancel; panel drafts make the grid's Edit unavailable with its reason.
6. At phone width, Close with a draft asks first; Discard returns to the grid on the same row.

## Out of scope

- Forms of any sort beyond the panel's own fields, and editors for types other than `text` (EDITING.md's Still to build, item by item).
- Adding or deleting rows from the panel.
- An application body in the panel; tabs and sections as library components beyond the def's sections.
- Following by keys in the list and the board.
- A panel for one cell.
- Phases 2–4 of the earlier draft: named sorts, preset views, header slots, filled counts, row actions that know their target, the empty state, the columns count and touch row height.
