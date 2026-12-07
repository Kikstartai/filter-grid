# The row panel and the features around it

The design for a panel that opens beside the grid for one row, and for six smaller features, with the plan for building them in four phases. The ideas come from the Signalt table (`github.com/Codehagen/Table`), a client-side table built on the same UI SDK. Its features are taken; its architecture is not, because it filters, sorts and totals an in-memory array.

**Not built.** It builds on editing ([EDITING.md](EDITING.md)) and touches `data-grid.tsx`, `grid-primitive.ts`, `grid-header.tsx`, `row-features.tsx`, `messages/en.json`, `styles.css`, `filter-pills.tsx`, `filter-sidebar.tsx`, `field-filter.tsx`, `saved-view-actions.ts` and the query store.

Before building, settle: the base/bound component split conflicts with AGENTS.md's one-component rule.

## Goal

Opening a row must feel like a reading pane: one click or key, the panel is there, and moving through the grid moves the panel with it.

- The grid stays usable while the panel is open. Nothing is modal.
- The panel is useful with no application code: it lists every field of the row.
- The application owns the content. The library has no domain names, so it supplies the shell and the row, never the sections.
- No lag. The marks are under [Lag measurements](#lag-measurements).

## Principle

The same one as editing: nothing here may weaken the query side.

- The application still decides what runs. A named sort or a preset view it refuses shows the refusal after the request, like any other.
- Every request stays bounded. The panel adds one read, by key.
- A grid that uses none of this renders and loads exactly what it does today.

## The row panel

### Opening and closing

- **A click on the row's title** opens the panel. This is the control `onRowOpen` already has, so no cell gains a new click.
- **Enter on any cell** opens it, as Enter opens a row today.
- **Open** in the row actions menu opens it.
- **The close button** closes it. **Escape** closes it when focus is in the panel, unless a popup inside it is open or the user is typing in a field there.
- A click on any other cell still selects that cell. It doesn't open the panel.
- An application that passes `rowHref` keeps its link: a plain click opens the panel, and a middle click or Ctrl+click opens the link in a new tab.

### Following

While the panel is open it shows the active row, as the reading pane in Outlook or Mail does.

- The arrow keys, Page Up, Page Down and a click on any cell move the active cell as always, and the panel changes to that row.
- The change is immediate, with no animation and no loading state for the fields: the row is already in the browser.
- **Previous** and **Next** buttons in the panel's header step one row and scroll it into view. They are unavailable at the first and last loaded row.
- The open row is marked in the grid.
- Group headers and Load more rows aren't rows. The panel keeps its row while one is active.

### Expanding

- **Expand** in the header switches the panel between its normal width (420 px) and a wide one (720 px). The button is a toggle and says which way it goes.
- A handle between the grid and the panel resizes it by drag or by the arrow keys, from 320 px up to 70% of the container. It is UI SDK's Resizable.
- The width and the expanded state persist per grid, beside column state, through the same persistence the application may supply.
- When the container is under 720 px wide, the panel covers the grid, Expand is hidden, and closing returns to the grid at the same row.

### The open row

- The open row's key is kept in the URL (`row=<key>`), under the grid's `urlPrefix`. A reload or a shared link opens the same row. It is never part of a saved view.
- Opening pushes a history entry, so Back closes the panel. Following replaces it.
- A row that isn't among the loaded rows (after a reload, or a link to a row far down) is read by its key. See [Layers](#layers).
- **The row no longer matches.** After a filter, sort or search change, the panel keeps its row and says "Not in these results". Previous and Next are unavailable.
- **The row is gone**, or the scope doesn't hold it: the panel says "This row wasn't found", with the close button.

### Content

- **The header:** the row's label (`rowLabel`), Previous, Next, Expand and Close.
- **The default body:** every field of the def, hidden columns included, as a label and a value. Values are formatted exactly as cells are, through the layout's cell for the field when it has one.
- **The application's body:** a function of the row. It replaces the default body or sits above it, as the application chooses. Tabs, sections and anything it loads are its own, built from UI SDK.
- **A footer slot** for the application's actions.
- The body scrolls on its own, in UI SDK's Scroll Area. The header and footer stay.

### Focus and screen readers

- Opening leaves focus in the grid, so the arrow keys keep moving rows.
- **F6 and Shift+F6** move focus between the grid and the panel, the same region keys editing uses for the edit bar.
- Closing from the panel returns focus to the open row's cell.
- The panel is an `aside` named by its title. Opening and closing are announced politely; following isn't, since the grid already announces the active cell.

### In Edit mode

- Enter edits, as [EDITING.md](EDITING.md) says, so the panel opens by the title or the row actions.
- The panel still follows the active row, and the default body shows a draft value with the changed mark.
- The panel never edits. Forms are still out of scope.

## The other features

### Named sorts

- One toolbar button opens a menu of named orders, such as "Revenue, highest first". Each is a label and one to three sort columns.
- The application passes them as a layout prop on the component, like `cells`. They are never in the def.
- The first entry is the default order, the def's `defaultSort`.
- An order the source can't run now is unavailable with its reason, as a header sort is.
- When the query's sort matches an entry, it is checked. When it matches none (a header click), nothing is checked and the button shows the sort is custom.
- The Sort button (`SortMenu`), header clicks and header menu stay.

### Preset views

- The application passes views of its own: a name, a query string and optional column state. They list above the user's saved views, with no rename or delete.
- Applying one is applying a saved view. The trigger shows the applied name, as it does today.
- A preset the application refuses shows its message after the request.
- A user can change a preset's query and save the result as a view of their own.

### Filled counts

- A def may name `filledFields`. For each, the grid shows how many of the matching rows have a value, as a count and a percent with a bar.
- It follows the rule totals follow: present only when the application supplies it, and counted over every matching row.
- It shows in a row under the column headers, and beside the sums in the totals row.

### Header slots

- `headerExtra`: a function of the field that fills a second row under the column headers. Filled counts use it.
- `headerMenuItems`: a function of the field that adds the application's items at the foot of the column menu, with `onHeaderAction` as the callback.

### Row actions that know their target

- `rowActions` also receives the field under the pointer and the rows the action applies to: the selection when the row is part of it, otherwise that row.
- With everything matching selected, the target is the selection, not a list of rows.
- The rows the menu applies to are marked while it is open.
- A long press opens the menu on touch screens.

### An empty state

- `empty`: the application's content shown instead of "No rows match.". It is told whether any filter is on, so an empty table and an empty result can differ.

### Small ones

- The columns trigger shows "8/10 columns".
- Rows are 44 px tall on a coarse pointer.

## Layers

- **Core:**
  - `fetchRow(key)` on every `DataSource`, returning one row or null. `withScope` ANDs its filters in, so a scoped source never returns a row outside its scope.
  - The open row's key on the query store, and `row` in the URL codec.
  - `filledFields` in `BaseGridDef`, and a filled count beside each total.
- **Grid functions:**
  - An optional `row(id, signal)` function; the demo answers it with one statement by the key, checked against the def before any SQL.
  - Filled counts beside the totals, one `count(column)` per `filledFields` column in the demo's totals statement.
- **React:**
  - Base `RowPanel` (header, body, footer; props and callbacks only) and `RowPanelLayout`, the Resizable pair of grid and panel.
  - Bound wrappers of the same names under `src/ui`, reading the open row, the active row and the persistence.
  - Base `SortPresets`; `SavedViews` gains `presets`; `DataGrid` gains `headerExtra`, `headerMenuItems`, `empty` and the wider `rowActions`.
  - Every sentence in core's `messages/en.json`.
- **Demo:** the orders grid opens a panel with one application section above the default body, named sorts and three preset views. A part page shows the panel alone.

Built entirely on UI SDK: Resizable, Scroll Area, Button, Tooltip and Menu. No Drawer: it is modal and drags from a screen edge, and the panel is neither.

## Patterns to take with them

Seen in the Signalt table and worth copying where the phase touches the code:

- **One delegated row menu.** One menu around the body finds its row and field from the event. Phase 4 checks whether ours wires more than this needs.
- **Preview locally while dragging.** A drag shows its result inside the grid and tells the application once, on release.
- **Rows before measurement.** Their server render draws the first rows before the viewport is measured. Phase 4 checks what ours draws.

## Testing

- **User journeys:** each phase lists scripts of real clicks and key presses. Each becomes a Playwright test using only real input, and is driven by hand in the running demo, following `/verify`, before the phase is reported done.
- **Unit tests** in core, React and the demo's server. `fetchRow` is tested on the memory and server sources and under `withScope`; the demo has no scoped grid, so a row outside a scope is proven there and not in a journey.
- **Database:** `fetchRow` and filled counts in `test:db`. Nothing here writes, so no rollback test is needed.
- **Read mode unchanged:** a grid with no panel, no named sorts and no presets passes every existing test untouched.

### Lag measurements

Measured as editing's are: on the production build, by the lag script, at normal CPU and at 4x slowdown, at the 95th percentile. A is at most 16 ms, B at most 50 ms.

1. **Following:** an arrow key to the panel showing the next row. A at normal speed, B slowed.
2. **Opening:** a click on the title to the panel painted. B at normal speed.
3. **Expanding and resizing:** no frame over 50 ms.

Following changes only the panel and the two rows whose open mark changes.

### Checks per phase

| Suite                                    | Phases  | Rough time |
| ---------------------------------------- | ------- | ---------- |
| unit, typecheck, lint                    | all     | 3 min      |
| build, then browser (e2e)                | all     | 7 min      |
| lag script                               | 1       | 3 min      |
| database                                 | 1 and 3 | 6 min      |
| by hand in the demo, following `/verify` | all     | 10 min     |

## Plan

Each phase is one commit series, checked and driven by hand before the next starts.

### Phase 1: the row panel (the largest)

- **Build:** everything under [The row panel](#the-row-panel), `fetchRow` and `GET /row`, the URL key, and the demo's panel.
- **Journeys:**
  1. Click a row's title. The panel opens beside the grid with that row's label and every field, the row is marked, and the URL holds its key.
  2. Press Down three times. The panel shows each row in turn, and focus never leaves the grid.
  3. Press Expand. The panel is wide. Reload. It is still wide and shows the same row.
  4. Drag the handle, then use the arrow keys on it. The panel resizes within its limits and the grid's columns stay aligned.
  5. Press F6, then Escape. The panel closes and focus is on the row's cell. Press Back after opening again: the panel closes.
  6. Open a row, then add a filter that removes it. The panel keeps the row and says "Not in these results".
  7. Open the page with a `row` key far past the first page. The panel shows that row.
  8. Open the page with a `row` key that doesn't exist. The panel says the row wasn't found.
  9. At phone width, open a row. The panel covers the grid, and Close returns to the same row.
- **Done:** every journey passes both ways, the lag marks are met, every check passes, and a grid without a panel is unchanged.

### Phase 2: named sorts and preset views

- **Build:** `SortPresets`, `presets` on `SavedViews`, and both in the demo.
- **Journeys:**
  1. Open the sort menu and pick "Total, highest first". The rows reorder, the entry is checked, and the URL holds the sort.
  2. Click another column's header. No entry is checked.
  3. On the large grid, an order the demo refuses shows its message after the request.
  4. Apply a preset view. Its name shows on the trigger, and it can't be renamed or deleted.
  5. Change a filter, then save as a new view. The preset is unchanged.
- **Done:** every journey passes both ways and every check passes.

### Phase 3: header slots and filled counts

- **Build:** `headerExtra`, `headerMenuItems` and `filledFields` end to end.
- **Journeys:**
  1. The small grid shows a filled percent under two columns. Add a filter. Both change with the count.
  2. On a grid whose functions leave out the totals, no filled counts show.
  3. Open a column menu and pick the demo's own item. Its callback fires with that field.
- **Done:** every journey passes both ways, and the database checks pass.

### Phase 4: the rest

- **Build:** the wider `rowActions` with long press, `empty`, the columns count, touch row height, and the two checks under [Patterns](#patterns-to-take-with-them).
- **Journeys:**
  1. Select three rows and right-click one of them. The action reports three rows. Right-click an unselected row: one.
  2. Filter to no rows. The demo's empty state shows, with its action.
  3. At phone width, rows are 44 px and a long press opens the row actions.
- **Done:** every journey passes both ways and every check passes.

## Out of scope

- Editing in the panel, and forms of any sort.
- A panel for one cell. The Signalt table has one for its enrichment cells; ours is per row.
- Tabs, sections and fields as library components. The application builds its content from UI SDK.
- A count on each preset view. It costs one count per view on a server grid.
- Named sorts or preset views in the def.
- Min, max and counts beyond filled.
- Per-cell saving marks. Editing uses drafts.
- The Signalt table's own domain: runs, sources, credits, sheet tabs and its assistant.
