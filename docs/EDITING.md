# Editing in filter-grid

The design for editing the grid like a spreadsheet. The model, the keys and the session are built with a text editor; the other editors are under [Still to build](#still-to-build), and the choices the code makes are under [Decisions](#decisions).

## Goal

Editing must feel as fast and fluid as Excel or Google Sheets, and behave the way people who use them expect.

- No lag. Work with lag isn't done and doesn't go to the user. The marks are under [Lag measurements](#lag-measurements).
- Standard behaviour by default. Every key and click below matches Excel, Google Sheets or Airtable, and says which. The one exception is under [Deviations from standard](#deviations-from-standard).

## Principle

Editing is always secondary to querying. Nothing about editing may weaken the query side:

- Editing changes nothing about what the query can express; the application still answers, and refuses, every read.
- Paging stays keyset.
- Counts, totals and facets stay live and exact, because a save is an ordinary `UPDATE`.

Read mode behaves and performs as it would with no editing at all, and runs no editing code: editors load only in Edit mode. Where a design point conflicts with this, the query side wins.

## The model

### Edit mode

- An **Edit** button on the table layout turns Edit mode on. The list and the board don't edit. The mode is kept in the URL (`edit=1`), never in a saved view.
- Edit mode shows only when the grid can edit: the application lists editable fields in the provider's `editable` prop and the source supplies `saveEdits` (`listGridEditableFields`).
- An edit bar sits above the grid. See [The edit bar](#the-edit-bar).
- The query controls are unavailable while in Edit mode, and Back discards the drafts with a notice. See [Unsaved changes](#unsaved-changes).

### Drafts

Edits are drafts in the browser until **Save**. Nothing goes to the network while the user types.

- A draft changes only its own cell, at once, with no saving state and no flicker. The changed cell carries a quiet changed mark.
- Each draft is checked in the browser when the user leaves the cell, against the field's type and rules.
- Saving another value into a cell, then the original value, removes the draft.

We chose drafts over saving each cell, as Salesforce, Power Apps, SAP Fiori and Dynamics do and Google Sheets, Airtable and Microsoft Lists don't:

- Typing never waits on the network.
- Cancel gives a clean way out, and the user can review everything before committing.
- Conflicts are checked once, at Save.
- It matches the feeling of an explicit Edit mode over business records.

The costs are handled below: the query is locked while editing, Back says what it discarded, a link to another page asks first, and failures at Save are shown cell by cell.

### Saving

- **Save** sends every draft in one request. The server checks each cell and writes them all in one transaction, all or nothing.
- **Conflicts:** each edit carries the value it expects the cell to hold (`expected`). The server writes only if the cell still holds it.
- **When anything fails** (a refusal, a conflict or a rule), nothing is written. The response names each failed cell and its reason, and the grid marks them. See [Invalid, refused and conflicting cells](#invalid-refused-and-conflicting-cells).
- **After a successful save**, the grid patches the saved rows in place, drops any the query no longer matches, reloads the count, totals and facets, and leaves Edit mode.
- A request holds at most `editLimit` cells: the provider's `editLimit` prop (500 by default) bounds the browser, and each source checks its own cap (`DEFAULT_EDIT_LIMIT` when the application names none).

### Freshness

- While drafts exist, the layout holds still: rows keep their places, and the count, totals and facets keep the values from before editing.
- A row whose drafts no longer match the filters is marked as such.
- The query is locked in Edit mode. See [Unsaved changes](#unsaved-changes). Grouping and manual order are unavailable too.

### Unsaved changes

Nothing in the grid can change the query while in Edit mode, so nothing has to be refused after the fact and the URL is never written back:

- The filters, pills, facets, sort, search, Match any, grouping, the layout switch and saved views are unavailable with the reason "Leave Edit mode to change this." Save or Cancel ends Edit mode first.
- Back, Forward, a link to the same page or a pasted URL still move the query. One that leaves Edit mode or changes the query discards the drafts, and the grid says "2 unsaved changes were discarded." until the query moves on or Edit mode starts again.
- A link to another page asks first. The prompt is UI SDK's Alert Dialog: it says "You have 3 unsaved changes", with **Save**, **Discard** and **Keep editing**. **Save** saves, then follows the link; **Discard** drops the drafts and follows it; **Keep editing** stays. While Save is unavailable (an invalid cell, or over `editLimit`), the prompt's Save is unavailable with the same reason.
- Back to another page goes at once, and the drafts go with the page.
- Closing or reloading the tab gets the browser's own warning.

### Which cells can be edited

- The application names the editable fields in the provider's `editable` prop, and a server grid edits only when it supplies `saveEdits`. Its `saveEdits` checks every cell again.
- The key and the manual-order field are never editable.
- The lane field is editable only to the lanes its transitions allow, through the same transitions hook the board uses. Its list shows only those lanes.

## Behaviour

One set of keys for every editor, as in Excel and Google Sheets. No editor brings its own model.

Terms:

- **Selected:** a cell has the outline and no editor.
- **Typing mode:** editing started by typing a character (Excel's Enter mode).
- **Caret mode:** editing started by Enter, F2 or a double-click (Excel's Edit mode).

### Selecting

As in read mode, matching Excel and Sheets:

- The arrow keys, Ctrl+arrows, Home, End, Ctrl+Home, Ctrl+End, Page Up and Page Down move.
- Shift with any of them, a drag, or Shift+click extends a range.
- Shift+Space selects the rows, Ctrl+Space the columns, Ctrl+A everything.
- A click on a row number selects that row's cells.
- The column headers of a selected range are highlighted.
- Whole-column and Ctrl+Shift+arrow ranges stop at the last loaded row, and so does Ctrl+A. Excel and Sheets reach the sheet's end; rows past the loaded ones aren't in the browser.

### Keys on a selected cell

- **Typing a character** starts typing mode with that character as the new value (all three).
- **Enter or F2** starts caret mode with the caret at the end (Sheets and Airtable; Excel's Enter moves down, but Enter is the edit key most people know). A double-click starts it with the caret where the user clicked; see [Mouse](#mouse).
- **Enter on a list cell** opens its list with the current value highlighted (Airtable). **Alt+Down** opens it without typing (Excel, Sheets).
- **Space** on a Yes/No cell toggles it, and so does **Enter** (Excel's and Sheets' checkboxes). On any other cell Space is a character like any other: it starts typing mode with a space as the new value (Excel, Sheets).
- **Delete** clears the cell or the range (all three). A cell that can't be empty becomes invalid, "Required".
- **Backspace** clears the cell and starts typing mode (Excel).
- **Tab and Shift+Tab** move right and left across editable cells, wrapping to the next or previous row (Excel's protected sheet). With a range selected they move within it (Excel).
- **Ctrl+;** puts today's date in a date cell (Excel, Sheets).
- **Ctrl+C, Ctrl+X, Ctrl+V** copy, cut and paste, as drafts. See [Copy, cut and paste](#copy-cut-and-paste).
- **Ctrl+Z** undoes; **Ctrl+Y** or **Ctrl+Shift+Z** redoes (Excel, Sheets, Airtable).
- **Ctrl+D** fills down and **Ctrl+R** fills right (Excel, Sheets).
- **Ctrl+S** saves the drafts.
- **Escape** clears a cut mark and leaves the selection as it is (Excel, Sheets). It never leaves Edit mode.
- **F6 and Shift+F6** move focus to the edit bar and back (Excel's region keys), so focus never leaves the grid by Tab and a keyboard user is never trapped.
- **Shift+F10 or the menu key** opens the row actions, as in read mode. Enter doesn't open the row in Edit mode; the row's link and actions still do.

### Keys while editing text or a number

- **Left and Right:** in typing mode they save and move; in caret mode they move the caret (Excel).
- **Up and Down:** in typing mode they save and move; in caret mode they move between lines of long text and do nothing on one line (Excel).
- **Shift+arrows:** in typing mode they save and extend the range; in caret mode they select text (Excel).
- **F2** switches between typing and caret mode (Excel).
- **Home, End and Ctrl+arrows** move the caret in both modes.
- **Enter** saves and moves down; **Shift+Enter** moves up. With a range selected they move within it (Excel).
- **Tab and Shift+Tab** save and move right or left.
- **Ctrl+Enter** saves the value into every editable cell of the range and stays (Excel, Sheets).
- **Escape** cancels the edit and stays on the cell. One press, always (all three).
- **Ctrl+Z** inside the editor undoes typing, as in any text box.
- **Ctrl+S** saves the edit, then saves the drafts.

Number cells don't step with Up and Down (Excel, Sheets). Any text may be typed; text that doesn't parse becomes invalid when the edit ends.

### Lists: single option, lookup and lane

- The cell is the input, with its list attached beneath it.
- Typing filters, with the first match highlighted, so "su" then Enter picks Support. Matches that start with the text come first, then those that contain it.
- Up and Down move through the list. **Enter or Tab** takes the highlighted option and moves on, down or right. A click on an option takes it and stays (Sheets).
- **Escape** cancels the whole edit in one press, list open or not (Sheets).
- Committing text that matches no option makes the cell invalid, "Not one of the options", as Sheets' validation warning does. Committing empty text clears the cell.
- The selected list cell shows a ▾; a click on it opens the list (Sheets, Airtable).
- **Lookup:** the options come from the server as the user types. It waits for a pause, cancels old requests and keeps showing old results until new ones arrive. The current label comes from the label store, with no request.

### Several options

- Chips in the cell, with the text at the end. Typing filters the list.
- **Enter** adds or removes the highlighted option and keeps the list open (Airtable).
- **Backspace** in empty text removes the last chip; a chip's × removes it.
- **Tab and Shift+Tab** save and move. A click elsewhere saves.
- **Escape** cancels the whole edit, like every other editor.
- At `maxValues`, the options not chosen are unavailable with the reason.
- A free-text array works the same way: Enter or a comma adds the typed text as a chip.

### Long text

- The editor grows downward over the rows below, up to about eight lines, then scrolls.
- **Shift+Enter or Alt+Enter** adds a new line (Airtable's long text, Excel's Alt+Enter). Enter saves and moves down.

### Dates and date-times

A date is typed as text in the cell, with a calendar on demand (Excel, Sheets, Airtable, Salesforce):

- The text is read in the locale by UI SDK's `parseDate`: the locale's part order, month names and ISO (`2026-03-04`).
- While editing, a format hint such as `DD/MM/YYYY` shows, from `datePattern` (Airtable).
- **Alt+Down** opens UI SDK's Calendar beneath the cell. A pick there takes the date.
- The keys are the text keys: Enter and Tab save and move, and Escape cancels in one press.
- Text that doesn't parse makes the cell invalid, "Not a date".
- A date-time works to the minute; an unchanged minute writes nothing.

### Mouse

- A **click** selects a cell. While another cell is being edited, the click saves that edit first (Excel, Sheets).
- A **click on the selected cell** does nothing more (Excel, Sheets).
- A **double-click** starts caret mode with the caret at the click (Excel, Sheets).
- A **click on a Yes/No checkbox** toggles it, even when the cell isn't selected (Sheets, Airtable).
- A **click outside the grid** while editing saves the edit and leaves the cell selected (Excel, Sheets).
- A **click on Save** while editing saves the edit, then the drafts.
- A **click on a link** in a cell selects the cell; links don't open in Edit mode (Sheets opens a link only from its popup).

### Copy, cut and paste

- **Copy** puts the selection on the clipboard as tab-separated text, as read mode does, drafts included. Paste parsing reads the formatted values back.
- **Cut** marks the range with a dashed outline and clears it, as drafts, when it's pasted (Excel, Sheets). Escape or another edit drops the mark. Cut over cells that can't be edited is unavailable with the reason; copy still works.
- **Paste** reads tab-separated text and HTML tables from Excel and Sheets, quoted multi-line cells included, from the active cell rightward and down.
  - One value pasted onto a range fills it, and a block onto a range that's an exact multiple of it repeats (Excel, Sheets).
  - Rows past the last loaded row are dropped and counted. Excel and Sheets extend the sheet and Airtable adds rows; the grid never creates rows.
  - Read-only cells are skipped and counted (Airtable's computed fields).
  - A paste is one undo step and one notice, such as "Pasted 40 cells, 3 skipped".
  - Over `editLimit`, the paste is unavailable with one notice and nothing changes.
  - Pasting while editing pastes text into the editor; in single-line text, new lines become spaces.
- **Parsing**, shared by typing and paste:
  - Numbers and money: the locale's decimal and group marks, a leading currency symbol or code, a minus or parentheses for negative. More decimals than the field holds is invalid, never silently rounded.
  - Yes/No: yes, no, true, false, 1, 0, ✓, x or empty, ignoring case.
  - Options: the label or the value, ignoring case and outer spaces.
  - Several options: split on commas and new lines, then as options.
  - Dates: through `parseDate`, as above.
  - Anything that doesn't parse is kept as an invalid draft holding the text, with its reason, as Sheets' validation warning does.

### Range edits

All are drafts and one undo step each. Read-only cells are skipped and counted. Ranges cover loaded rows only.

- **Ctrl+D** fills the top row down, and **Ctrl+R** the left column right (Excel, Sheets).
- **Ctrl+Enter** sets the edited value in every editable cell of the range (Excel, Sheets).
- **Delete** clears the range.
- **Paste** fills from the top-left cell, as above.

### Cell types in Edit mode

Cells stay formatted in Edit mode exactly as in read mode, and option cells keep their badges (Excel, Sheets, Airtable). Only the cell being edited shows its value raw, changing as little as possible (Airtable), and it's formatted again when the edit ends.

- **Text:** the text, edited in place. A link shows as plain text while editing.
- **Integer and id:** while editing, the digits without thousands separators, right-aligned. A decimal is invalid.
- **Decimal:** while editing, the stored digits without thousands separators, right-aligned.
- **Money:** while editing, the currency symbol stays as a fixed prefix and the decimals stay; only the thousands separators drop, so `R 1 160,00` becomes `R 1160.00`. Right-aligned, in major units.
- **Yes/No:** a checkbox in Edit mode, which a click, Space or Enter toggles. There is no editor.
- **Single option and lookup:** the badge; while editing, the label as text in the list's input.
- **Several options:** the badges; while editing, chips.
- **Date and date-time:** the read-mode date; while editing, the date as text in the locale's part order, as `parseDate` reads it.
- **Custom cells:** the application's cell; while editing, the field type's editor.

Each editor is the cell itself: borderless, transparent, in the cell's font, padding and alignment, never a floating box. Editors are built for cells from UI SDK's core behaviours (`createInlineEdit`, the collection and listbox behaviours, `parseDate`, the Calendar and the number helpers), not its full form components, which bring their own keys and focus. Only the active cell renders an input, drawn by the row part, never one part per cell.

### The edit bar

- **Save**, **Cancel** and the number of changed cells, such as "3 changes".
- Problems add a count, such as "2 to fix". A click on it, or Enter after F6, moves to the next invalid, refused or conflicting cell (Salesforce's error list).
- Save is unavailable, with its reason, while nothing has changed, while any cell is invalid, or over `editLimit`. Ctrl+S while Save is unavailable announces the reason and moves to the first problem.
- Save or Ctrl+S while editing saves the edit first.
- **Save** saves and leaves Edit mode. **Cancel** discards every draft and leaves, without asking (Salesforce, Power Apps).
- Leaving any other way is covered by [Unsaved changes](#unsaved-changes).
- After Save or Cancel, the same cell stays selected in read mode.

### Read-only cells

Read-only cells must look read-only in Edit mode. Nothing about one may look like an editor that does nothing.

- They're muted, and their column header carries a lock.
- Arrows and clicks reach them, so they can be selected and copied. Tab skips them (Excel's protected sheet).
- Typing, Enter, F2, a double-click, Delete, cut or paste on one shows its reason, such as "Order number can't be edited", and changes nothing (Sheets' protected range, shown in place rather than as a dialog).

### Invalid, refused and conflicting cells

- **Invalid** (the browser's check when the edit ends): the cell keeps the typed text and is marked, with its reason on hover, on focus and to screen readers. Editing it again starts from that text; Delete or undo removes it.
- **Refused** at Save by a server rule: the same mark, with the server's reason. Editing the cell clears it.
- **Conflict** (the cell changed since loading): the cell shows the value it now holds, with **Keep mine** and **Take theirs** in its popover and in the edit bar's problem list, which also lists both for every conflict at once. Typing a new value counts as Keep mine.
- Nothing is written while any of these exist.

### Undo and redo

- One step per committed edit. A paste, fill, Ctrl+Enter or range delete is one step.
- Undo and redo select the cells they change and scroll them into view (Excel, Sheets).
- Undoing back to the saved value removes the draft.
- The history ends when Edit mode ends, which Save and Cancel both do, as Excel's ends when the file closes.

### Scrolling, focus and screen readers

- Scrolling while editing keeps the editor open, and the active row stays mounted even off screen. Typing scrolls it back into view (Excel).
- Focus is on the grid while a cell is selected and on the editor while editing, and returns to the grid when the edit ends.
- The grid is a `role="grid"`. A cell carries `aria-readonly` when read-only, and `aria-invalid` with its reason in `aria-describedby` when invalid; a changed cell says so in its description.
- The editor's label names the column and row, such as "Status, row 12".
- A polite live region announces entering and leaving Edit mode, the change count, paste and fill results, Save's result and an unavailable Save's reason.

### Deviations from standard

- Ranges, Ctrl+A and paste stop at the last loaded row, and paste never adds rows. Excel and Sheets reach the end of the sheet and grow it, but the rows past the loaded ones aren't in the browser, and the grid never creates rows.

## Layers

Editing lives in the existing packages, behind its own entry points, like `./memory`. It's not a separate product or package. Core and React each gain a `./edit` entry, and a server grid edits through the application's `saveEdits` function. An application that only reads never imports editing code: a test checks that no read entry point imports from `./edit`.

- **Core:**
  - Edit types and `validateCellValue` (type, `nullable`, options, array items, `maxValues`, length).
  - Strict parsing and formatting of cell text, shared by typing and paste.
  - A draft store keyed by row and field: drafts, undo history, invalid and failed cells. The `RowStore` stays read-only until a save succeeds.
  - `saveEdits` and `matchesRow` on every `DataSource`; editing in `createMemorySource`'s `saveEdits` with its own editable fields.
  - `editLimit` as a provider prop (500 by default), and edit mode on the query store.
- **The SQL source:**
  - Its `edit` option, checked against the def and the editable fields before any SQL, and tested on a probe table.
  - One statement in one transaction that locks rows in key order and compares each expected value with the stored one. Every value is bound.
  - An optional `edit.authorize` hook.
  - Errors are codes, never English.
- **React:**
  - The Edit button, the edit bar with Save and Cancel, the unsaved-changes prompt (UI SDK's Alert Dialog) with the browser's leave warning, and read-only cells.
  - The editors and keys above, and marks for changed, invalid and failed cells from `--ui-*` tokens; range edits and copy, cut and paste are [still to build](#still-to-build).
  - Every sentence in core's `messages/en.json`.
  - The components live under `src/ui` and read the grid from the provider; Edit mode hands the grid its session through `GridEditContext`.
- **Demo:** an `/editing` page over in-memory rows with every field type editable. The orders grid doesn't edit the shared database by default.

## Testing

- **User journeys:** step-by-step scripts of real clicks and key presses with the expected result, each a Playwright test in `apps/demo/e2e/editing.spec.ts` using only real input: no double-click shortcuts, no focus or state set from code. Each is also driven by hand in the running app before an item is reported done. Reason: browser tests that started editing through double-click and code-set focus all passed while a person could not edit.

- **Unit tests** in core, React and the demo's server. The demo's route is tested with a fake SQL runner. Parsing has property tests for typing and paste.
- **Database:** one test inside a transaction that always rolls back. Browser tests never write to Postgres.
- **Read mode:** the full checks in `AGENTS.md` must show it unchanged.

### Journeys

1. Press Edit. Click the Title cell in row 1, type "Hello", press Tab, type "World", press Enter. Two cells show changed marks, the edit bar says 2 changes, and the count and totals haven't moved.
2. Press Save. The values are saved, Edit mode ends, the saved rows are patched in, and the count and totals reload.
3. Press Edit, change a cell, press Cancel. The cell shows its old value and Edit mode ends.
4. Press Edit and change a cell. The facets and the layout switch are unavailable, with "Leave Edit mode to change this." Press Back: Edit mode ends, the draft is gone, the grid says "1 unsaved change was discarded.", and the URL is not written again.
5. Press Edit, click a read-only cell and type. Nothing changes, and the cell says why.
6. With a cell changed elsewhere since loading, change it and press Save. Nothing is saved, the cell shows the conflict and its current value, Keep mine then Save succeeds.
7. Press Edit, select a Title cell, press Enter, type "!", press Left twice, type "?", press Escape. The cell shows its old value, still selected, with no draft.
8. Select a Title cell, type "Ab", press Right. The draft is saved and the next cell is selected. Press F2, press Left. The caret moves, and the cell stays in editing.
9. Select a cell and press Ctrl+S with one draft. The draft is saved and Edit mode ends.

### Lag measurements

Measured in the browser on the production build, by a script that types and tabs across rows, at normal CPU and at 4x CPU slowdown. It uses the Event Timing API (key press to next paint), Long Animation Frames and a MutationObserver.

- **The four numbers:**
  1. Typing in an editor.
  2. Starting an edit by typing on a selected cell.
  3. Moving on with Tab or Enter.
  4. Saving the drafts.
- **Grades** for the first three, at the 95th percentile: A is at most 16 ms, B at most 50 ms, and over 50 ms fails. The work must reach A at normal speed and B when slowed.
- **Also:**
  - No frame blocks the page for over 50 ms.
  - A fast burst of typing and Tab loses no keystrokes and no drafts.
  - Each keystroke changes only the active cell's elements.
- **The report** shows every number against these marks: `apps/demo/lag/lag-report.md`, written by `bun run --filter demo lag`.

## Decisions

Each is the choice the code makes, with its reason where the behaviour above does not give one.

- **Drafts, measured lag and one set of keys.** Saving each cell as the user went felt sluggish and left no Save or Cancel, and full form components in cells gave each editor its own keys; hence drafts, the lag marks and editors built for cells. Cells that could not be edited looked as if they could; hence the read-only look and its reasons.

- **Text only.** Core checks and parses every field type, and a source may declare any of them editable, but only the `text` type has an editor. A declared field of another type is read-only in the grid, saying it can't be edited here.
- **Compare-and-set vocabulary.** A cell edit is `{ id, field, value, expected }`, and a conflict answers `current`. `expected` stays true after Keep mine, which re-bases it on the current value; a name like `seen` would not.
- **Where the code lives.** The row panel's editing is `edit/row-edit.ts` in core and the lazy `edit/panel/` chunk in React, with the eager `EditableRowPanel`; see ROW-PANEL.md. In core, the wire contract (`model/edits.ts`), the checks every source runs on a save (`EDIT_CHECKS` and `normalizeCellEdits`, `model/edit-check.ts`), `validateCellValue` and its checks as data (`listCellChecks`, `model/cell-validate.ts`) and row matching (`model/match-row.ts`) sit in the model with their tests, because every source checks what it writes and the memory and HTTP sources are read entries; `edit/` holds what the browser's editor needs, the text parser, the draft store and the session (`edit/session/`, React-free and handed its formatter), exported through `./edit`, with the session's keys, sheet link and text editing in `./ui`. In React, `edit/` holds the owner (`editable-data-grid.tsx`, with `EditableDataGrid` and `EditButton`) and the settings hooks; `edit/session/` is the one lazy chunk, holding the React parts that draw the session; `edit/components/` holds the parts the chunk draws (the bar, the prompt, the conflict choice, the cell input). A test in each package walks every read entry and fails if it reaches edit-only code; the React one also fails if the eager `./edit` entry reaches the session or its components except by the dynamic import.
- **Who owns the session.** `EditableDataGrid` owns Edit mode and creates the session in the render that turns it on, from the chunk it fetched; the chrome above the grid and the grid's rows and cells get it in that same commit, the grid through `GridEditContext`. There is no `onReady` and no state lifted from a child: the grid attaches its sheet to the session from an effect, as an input attaches to a form. A browser test watches the page from the Edit press and asserts one commit adds the edit bar, flips the grid and redraws its rows, on the same grid element.
- **One mode state.** The owner works out one state for Edit mode (unavailable, grouped, read, opening, failed or open) from the URL mode, the chunk and the open session, and hands it to `EditButton` through a context of its own, so `EditButton` belongs inside `EditableDataGrid`. It also passes the settings (the source, the messages, the editable fields and `editLimit`) to the session on every render, the only place they are set.
- **Loading.** The chunk loads through a core store, never `use()` in render. The Edit press preloads on hover and focus, then waits for the chunk inside `startTransition` before turning the mode on, so the read grid stays on screen and the button says it is busy (`aria-busy`). A mode turned on by the URL, a reload or Back keeps the read grid and a busy Edit button until the chunk lands, then opens the session in one commit. The button, the bar and the grid all follow the same live mode, so they never disagree. A failed fetch is not cached: the read grid and an enabled Edit button stay, the button says the editing code could not load, and the next press fetches again.
- **Saves go to the current source.** The source is part of the settings the chrome passes on every render, so a source the application re-wraps (a new scope, say) while Edit mode is open receives the Save.
- **The session by job.** Plain TypeScript, no React, in core's `edit/session/`: `session-core.ts` (drafts, status, settings, the read-only refusal), `edit-text.ts` (which fields have an editor, a cell's editing text), `cell-tip.ts` (the reason tip), `problems.ts` (Save's unavailable reason, the walk through cells to fix), `saving.ts` (Save and Cancel), `conflicts.ts` (the active cell's conflict, Keep mine and Take theirs) and `leaving.ts` (the discard on a navigation, the prompt for a link to another page, and the tab closing). `edit-session.ts` only composes them. Core's `./ui` holds `sheet-link.ts` (the grid's sheet: moves, Tab order, focus, cell lookup), `text-editing.ts` (the cell being edited, its text, typing and caret modes), `edit-keys.ts` (every key and the double click) and `cell-editor.ts`. The React files beside them draw the session: `edit-cells.tsx` (the row view and the editor), `edit-chrome.tsx` (the bar, the prompt and the wiring that lasts as long as Edit mode), `edit-notes.tsx` and `conflict-popover.tsx`.
- **Saved answer.** `saveEdits` answers `{ saved: true, rows }` with the rows it wrote, read as the page reads them: the grid patches them in place in one batch, drops any the query no longer matches and reloads the summaries, instead of fetching every loaded page again.
- **Refusals.** Cell failures come back with `saved: false`, each cell by its first failing check in core's `EDIT_CHECKS` order; a list that is not cell edits, a bad id, a repeated cell, an expected value of the wrong shape or more than `editLimit` cells refuses the whole request, in every source, through `normalizeCellEdits`.
- **Dates.** Core reads ISO dates and local date-times to the minute; `parseCellText` takes a `parseDate`, so the date editor can pass UI SDK's.
- **Numbers.** The editing text uses the locale's decimal mark and no group marks. A group mark is accepted only before a full group of digits, so `1,5` in English is refused, never read as 15.
- **Text length.** A text cell holds at most 2,000 characters (`CELL_TEXT_MAX_LENGTH`).
- **Delete on a range** clears the active cell; clearing the range belongs to range edits.
- **Conflicts.** The cell shows the value it now holds and opens a popover with Keep mine and Take theirs; the edit bar offers both for the selected cell and for all.
- **Leaving.** The store refuses query and layout changes in Edit mode, so the only change that reaches the query is a navigation, which comes in as a `replace` and is never refused. The session watches the store: a navigation that leaves Edit mode or moves the query discards the drafts, announces it and hands the count to `EditableDataGrid` for the notice. A link to another page is held for the prompt before anything happens, and closing the tab gets the browser's warning. No history entry is added or rewritten.
- **Enter with Ctrl** does nothing: it belongs to range edits.
- **The lane field** is editable wherever the application lists it: a lane edit runs the same lane step check a board move does (`isLaneStepAllowed`, staying in the lane no step), and in the SQL source both pass the one `edit.authorize` hook. Reason: one rule for one column, decided in core (`EDIT_CHECKS`, see `docs/SOURCES.md`).
- **While a save is in flight** the cells take no keys and Cancel waits, so no draft is made that the save would drop.
- **A grouped query** never holds Edit mode: a navigation to a grouped URL turns it off and discards the drafts with the notice, like any navigation that leaves Edit mode.
- **One save step for every editor.** The grid's Save and the row panel's Save both call core's `saveDrafts` (`edit/save-drafts.ts`): one `saveEdits`, then the saved rows patched in and the summaries reloaded, or the failures marked and each conflict's `current` patched into the rows. `saving.ts` keeps only the grid's own concerns. Reason: one rule decided once in core (ROW-PANEL.md, Editing one row, rule 1).
- **The row panel edits one row.** `EditableRowPanel` edits the panel's text fields for one row, in every layout and while grouped, with drafts of its own, never in the URL, and never alongside Edit mode: while Edit mode is on the panel is hidden, and while the panel holds drafts the Edit button is unavailable. Which fields edit is this document's rule, through the same `editable`, `EDITOR_TYPES` (now in `model/edits.ts`, with `isFieldEditable`) and `resolveReadOnlyReason`. Reasons: ROW-PANEL.md, Editing one row, rules 3 to 9.
- **Form components in the panel, cell editors in the grid.** The panel's editors are UI SDK's Field and Input, sharing `parseCellText` (`commitDraftText` and `readDraftText`, `edit/draft-text.ts`), `validateCellValue` and `EDITOR_TYPES` with the grid. Reason: a full form component brings its own keys and focus, which is right in a form, where Tab walks the fields and the input owns its caret, and wrong in a cell, where the grid's one set of keys must win.
- **Lag fixes.** A row is measured once, the edit bar renders after the cells, and in Edit mode a row entering the overscan mounts after the paint. A row with no drafts keeps its identity, and only a drafted cell or the application's own cell gets the row with drafts laid over it, so starting an edit or moving on redraws one or two cells, not the whole row.

## Still to build

Only the `text` type has an editor (`EDITOR_TYPES`). The rest is built one item at a time: each item is built to [Behaviour](#behaviour), measured against the lag marks, and tried by the user in the running demo; it's committed only once the user approves. Then the next item starts. Reason: polishing the interaction unattended failed twice. Once the pattern is settled (after the single option, say), the remaining editors may run unattended.

1. Edit bar, Save, Cancel and the unsaved-changes prompt, refined.
2. The look of read-only cells.
3. Keys and text editing, refined, with long text.
4. Number and money.
5. Yes/No.
6. Single option.
7. Several options.
8. Lookup.
9. Date and date-time: text with `parseDate`, the format hint and the Calendar.
10. Copy, cut and paste.
11. Range edits: fill down and right, Ctrl+Enter, Delete.

## Out of scope

- Forms and dialogs beyond the row panel's own fields: `onRowOpen` and row actions are the seam.
- Formulas.
- User-defined columns.
- Adding or deleting rows.
- Several separate ranges, or deselecting part of a range.
- Selecting a column by clicking its header.
- A fill handle.
- Editing every matching row at once.
- Editing in the card list or lanes themselves: there a row edits in the row panel (`EditableRowPanel`).
