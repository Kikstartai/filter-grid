# filter-grid

A composable data grid with filters, in three layouts (table, list and board), built on [UI SDK](https://ui-sdk.dev). The grid, its filters and its layouts are separate parts around one observable query store. The library does not own your data: a client grid is given rows and does everything in memory; a server grid is given your functions and calls them.

Live demo: https://query-grid.vercel.app

The demo's [`/features`](https://query-grid.vercel.app/features) route walks through the grid features (several sort columns, export, selection, row open and actions, reorder and cells) over one client grid, with a note on how to try each.

## Principles

1. **Composition, not a monolith.** The grid, its filters and its layouts are separate parts around one query state.
2. **Agent-friendly by design.** Field, filter and sort defs are plain data; a refusal from the application reaches the user as a code with a message.
3. **The application owns its data.** It passes rows for a client grid, or functions for a server grid; what runs, and how fast, is its concern.

## Packages

Four packages, released together at the same version, so an application installs only what it runs: core alone under another framework, the React package for React, and the one source that matches its backend.

| Package                           | Depends on                             | Holds                                                                                                                                                                                                                                      |
| --------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@kikstart/filter-grid`           | `intl-messageformat`; UI SDK, optional | the core: the query contract, `OPERATORS`, the URL codec and sync, validation, actions and availability, the stores, the grid functions contract, the memory source, the edit session, the UI SDK behaviour and the ICU messages. No React |
| `@kikstart/filter-grid-react`     | core, React, UI SDK                    | the provider and hooks, and the components, each reading its grid from the provider                                                                                                                                                        |
| `@kikstart/filter-grid-sql`       | core                                   | `createSqlSource(def, execute)`: `GridFunctions` as parameterised SQL over one view, run by the application's own executor. No `pg`                                                                                                        |
| `@kikstart/filter-grid-postgrest` | core                                   | `createPostgrestSource(def, client, options)`: `GridFunctions` over PostgREST, through any client of the right shape. No auth                                                                                                              |

| Entry point                              | Holds                                                                                                                                                                                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kikstart/filter-grid`                  | field and query types, `OPERATORS`, the URL codec, validation, actions and availability, the stores and `createBoardStore`, chips, formatting, problems, `GridFunctions` and its result types                                     |
| `@kikstart/filter-grid/memory`           | `createMemorySource`, grid functions over rows in the browser, with `writeRows` and `deleteRows` for the application's own writes                                                                                                 |
| `@kikstart/filter-grid/conformance`      | `CONFORMANCE_DEF`, its rows and cases: one suite every source runs, so a filter means the same in memory, in SQL and through PostgREST                                                                                            |
| `@kikstart/filter-grid/edit`             | `validateCellValue`, `parseCellText`, `formatCellText` and `createDraftStore`, for editing (see "Editing")                                                                                                                        |
| `@kikstart/filter-grid/ui`               | the grid, board, row-picker, row-rail and editor behaviour built on `@ui-sdk/core` (an optional peer), for a component layer of your own                                                                                          |
| `@kikstart/filter-grid/messages`         | the English ICU catalogue (`en.json`, also at `./messages/en.json`), `formatMessage`, `formatProblem` and the `Messages`, `MessageKey` and `PartialMessages` types                                                                |
| `@kikstart/filter-grid-react`            | `FilterGridProvider`, `StaticFilterGridProvider`, the read hooks, `useCapabilities`, `useFeatures`, `useAvailabilityState`, `useFilterGridActions`, `FormatProvider`, `useFormat`, `useFormatProblem`, `useLocale`, `useCurrency` |
| `@kikstart/filter-grid-react/ui`         | the components (see "Components"), the ready-made cells, `GridCells` and `CellRenderer`                                                                                                                                           |
| `@kikstart/filter-grid-react/edit`       | `EditableDataGrid` and `EditButton`; the editor, the keys and the edit bar load when Edit mode first turns on                                                                                                                     |
| `@kikstart/filter-grid-react/styles.css` | layout and look for the package's own elements, on UI SDK's `--ui-*` tokens                                                                                                                                                       |

Every symbol has one home: nothing is exported from two entry points. Core's column-state API and saved-view store are imported from `@kikstart/filter-grid`, and its formatters (`formatList`, `formatCell`, `formatBoolean`, `formatChip`, `formatReason` and the message types) from `@kikstart/filter-grid` or `@kikstart/filter-grid/messages`.

## Features

What filter-grid does for a user, one sentence per feature, in the order AG Grid's documentation lists its features. A linked name has a detailed section below.

**Data and columns**

- **[Row data: client and server](#quick-start).** A client grid is handed its rows and does everything in the browser; a server grid calls the application's functions a page at a time, offers a feature only when its function is supplied, and shows a refusal as a message where the result would have been.
- **[Column definitions](#field-types).** One plain-data def per grid names the fields and their types (text, choices, numbers, money, dates, lists), the row key, and which fields filter, sort, group, total and search.
- **Column sizing, moving and pinning.** Users resize, reorder, hide and pin columns with the mouse or the keyboard, pinned columns stay in view as the grid scrolls sideways, and the arrangement is remembered per grid.
- **Column menu.** Each column header has a menu to sort, filter, group by, pin or hide its column, and the Columns menu shows, hides and pins every column in one place.

**Sorting, filtering and search**

- **[Row sorting](#sorting-by-several-columns).** Click a header or use the Sort button to sort by up to three columns, and Default sort returns to the def's order.
- **[Filtering](#operators).** Each field filters with the operators that fit its type (contains, between, any of, blank, date periods such as Last 7 days), several filters combine with Match all or Match any, and the application can add a hidden [scope](#scopes), such as a folder or the Bin, to every read.
- **[Filter UI](#filters-and-sorts).** Filters show as a pill bar above the grid or a sidebar beside it (a drawer on phones), with a control fitted to each type, "+ Add filter" for the extra ones, a facet panel listing values with their counts, and lookups that load their options as you type.
- **Quick filter (search).** One search box finds the rows whose chosen fields match every word typed, together with any filter and sort.

**Grouping and layouts**

- **[Row grouping and aggregation](#grouping).** Group the table by up to three fields, each group row showing its count and sums, with a totals row of live sums at the foot of the grid.
- **[Layouts (table, list, board)](#layouts).** The same query shows as a table, a list of cards that fits its width, or a board with a lane per value, picked from one switch and kept in the URL.

**Rows**

- **[Row dragging](#row-reorder).** Drag a row or card, or move it by keyboard, to keep your own order or to move a card to a lane the application allows, and a refused move goes back with its reason.
- **[Row selection](#selection-and-bulk-actions).** Select rows or cards with checkboxes and Shift, or everything matching the query, and act on them with the application's bulk actions in the selection bar.
- **[Row actions and context menu](#row-open-and-row-actions).** A row opens through a link or the application's callback, and its actions menu opens from its button, a right click or the menu key.
- **[Row panel](#row-panel).** Opening a row shows its fields in a view-only panel beside the grid that follows the arrow keys in the table, steps with Previous and Next, expands or resizes, keeps the row in the URL, and covers the grid on a phone.

**Cells**

- **[Cell editing](#editing).** Edit mode lets users change text cells like a spreadsheet, holding drafts in the browser until one Save writes them all, with undo, a check on each value and a warning when someone else changed the cell.
- **[Cell rendering and tooltips](#cells).** Values are formatted by type in the user's locale, choices can show as coloured badges, the application can draw any field its own way, and a cut-off cell shows its whole value in a tooltip.

**Output, state and access**

- **Status bar.** The table reports the rows loaded and any load error, and the count of matching rows sits wherever the application places it.
- **[CSV export](#export).** Export downloads the whole filtered, sorted result in the visible columns as a spreadsheet-safe CSV file, not just the rows loaded.
- **[Grid state](#the-url) and [saved views](#saved-views).** Filters, search, sort, grouping, layout and the open row live in the URL, so a link shares the grid as it is and Back undoes the last change, and users can save, rename and reapply named views.
- **Keyboard navigation and accessibility.** Every cell, menu, move and resize works from the keyboard, a range of cells copies as tab-separated text, and controls are labelled for screen readers, an unavailable one saying why.
- **[Localisation](#localization) and [RTL](#right-to-left).** Every sentence comes from one replaceable message catalogue with English built in, numbers, money and dates follow the application's locale and currency, and the grid mirrors on a right-to-left page.
- **[Theming](#styling).** The grid takes its look from UI SDK's design tokens, so dark mode and a restyle come from repointing them, with stable `qg-` classes for anything more.

**Planned**

- **Live updates**, deferred: an optional change feed, by polling or server-sent events, that patches the loaded rows and refreshes the counts.
- **The other editors**: number, money, Yes/No, options, lookup, date and long text, with copy, cut, paste and range edits (see [Editing in `DESIGN.md`](docs/DESIGN.md#editing)).

**Not planned**

- **Pinned rows**: the table's fixed totals row and the group rows already give the summary rows they are used for (decided 2026-12-08).
- **Pivoting and tree data**: neither fits a grid whose job is finding rows.
- **Excel export**: the CSV opens in every spreadsheet.
- **Master/detail**: the row panel shows a row's details beside the grid.
- **Pagination controls**: the grid scrolls endlessly, loading the next page as you go.

## Install

```bash
npm install @kikstart/filter-grid @kikstart/filter-grid-react @ui-sdk/core@beta @ui-sdk/react@beta
```

React 19 and UI SDK `0.1.0-beta.1` or later are peer dependencies of the React package. Both packages ship ESM and type declarations; the React package is compiled with the React Compiler.

Import UI SDK's stylesheet once at the app entry, then the package's, in that order:

```ts
import "@ui-sdk/core/web.css";
import "@kikstart/filter-grid-react/styles.css";
```

`web.css` gives every UI SDK component its look and defines the `--ui-*` tokens. The package does not import it for you: it belongs to the app, like any other UI SDK stylesheet, and sits in `@layer ui-sdk`. Put `@layer ui-sdk;` at the top of your global stylesheet so your own rules always win.

## Quick start

Write one def per grid: its fields, its sort, its lane field and totals. A def is plain data in a `.ts` file, so your server can import it too. The library has no domain names of its own; you pass your defs in.

```ts
// tasks-grid-def.ts
import type { BaseGridDef } from "@kikstart/filter-grid";

export const TASKS_GRID_DEF = {
  id: "tasks",
  defaultSort: [{ field: "due", direction: "asc" }],
  laneField: "status",
  totalFields: ["estimate"],
  searchFields: ["title"],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "title", label: "Title", type: "text" },
    { key: "status", label: "Status", type: "enum", options: STATUSES },
    { key: "due", label: "Due", type: "date" },
    { key: "estimate", label: "Estimate", type: "integer" },
  ],
  filters: ["title", "status", "due"],
  sorts: ["due", "title", "estimate"],
  groups: ["status"],
} satisfies BaseGridDef;
```

- **`filters`** is the one place a field becomes filterable: the filter bar, the sidebar, the phone drawer, "+ Add" and the column header menus offer these, in this order (see "Filters and sorts").
- **`sorts`** is the one place a field becomes sortable: the sort control offers these, in this order, and their column headers sort. A sort that is not a visible column is a field with `hidden: true` named in `sorts`.
- **`groups`** is the one place a field becomes groupable: Group by and Then group by offer these, in this order. Absent, nothing groups. A group is a choice or text field (an `id` field only with a `lookup`, never an `array`); a key naming no field, or a field that cannot group, is refused when a source is made, by `validateGridDef`, with `invalid_group_field`.
- `laneField` is the board's lane field; a board move changes it. `totalFields` are summed in the totals footer. `searchFields` are what the search box matches: `text`, `enum`, `integer`, `decimal` and `money` fields. A row matches when every word of the search is in one of them, contained in a text or enum field (by its stored value) or equal to a number.

### A client grid

Give the provider rows, an array or a promise of one. The library filters, sorts, searches, groups, counts and totals them in memory.

```tsx
"use client";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import {
  CountDisplay,
  DataGrid,
  FilterBar,
  FilterPills,
  LayoutSwitch,
} from "@kikstart/filter-grid-react/ui";

export function Tasks({ rows }: { rows: GridRow[] }) {
  return (
    <FilterGridProvider def={TASKS_GRID_DEF} rows={rows}>
      <CountDisplay />
      <FilterBar />
      <FilterPills />
      <LayoutSwitch
        layouts={[
          { layout: "table", label: "Table" },
          { layout: "list", label: "List" },
        ]}
      />
      <DataGrid />
    </FilterGridProvider>
  );
}
```

It is meant for lists held in full: up to a few thousand rows. Every change filters and sorts the whole array, which is instant at 400 rows (the demo's [`/memory`](https://query-grid.vercel.app/memory) route) and still under a frame at 5,000.

### A server grid

Give the provider your functions. `rows` is required; every other function lights up its feature only when you supply it, and without it the feature's control is absent.

```tsx
"use client";

import type { GridFunctions } from "@kikstart/filter-grid";

const ORDERS_FUNCTIONS: GridFunctions = {
  rows: (query, signal) => getJson("/api/orders/rows", query, signal),
  count: (query, signal) => getJson("/api/orders/count", query, signal),
  totals: (query, signal) => getJson("/api/orders/totals", query, signal),
};

// or, with no route of your own:
// createSqlSource(ORDERS_SQL_DEF, execute) on the server
// createPostgrestSource(ORDERS_GRID_DEF, client, { relation: "orders_grid" }) in the browser

<FilterGridProvider def={ORDERS_GRID_DEF} server={ORDERS_FUNCTIONS}>
  …
</FilterGridProvider>;
```

| Function      | Takes                                                            | Answers                                                 | Lights up                                              |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| `rows`        | a `RowsInput` (the query plus `limit`), a signal                 | `{ rows, nextCursor }`                                  | the table, the list, groups' rows, a lane's next pages |
| `row`         | a row key, a signal                                              | the row, or `null`                                      | the row panel's read of a row that isn't loaded        |
| `count`       | the query, a signal                                              | a number                                                | the count                                              |
| `laneCounts`  | a `LaneCountsInput` (the query plus `lanes`), a signal           | one `{ lane, count }` per lane                          | the board's lane counts                                |
| `laneRows`    | a `LaneRowsInput` (the query plus `lanes` and `limit`), a signal | one `{ lane, rows, nextCursor }` per lane               | the board                                              |
| `totals`      | the query, a signal                                              | one `{ field, available, sum, rows }` each              | the totals footer, group sums                          |
| `facets`      | a `FacetsInput` (the query plus `fields`), a signal              | `[{ field, value, count, sums }]` for those fields      | `FacetPanel`                                           |
| `options`     | a field, `{ query?, values? }`, a signal                         | `[{ value, label }]`                                    | a lookup field's picker and chip labels                |
| `groups`      | the query, a signal                                              | `{ groups, truncated }`                                 | grouping                                               |
| `export`      | an `ExportInput` (the query plus `columns`), a signal            | the CSV text                                            | `ExportButton`                                         |
| `saveEdits`   | `[{ id, field, value, expected }]`                               | `{ saved: true, rows }` or `{ saved: false, failures }` | Edit mode, with the `editable` prop                    |
| `changeLane`  | a `MoveWrite[]` core planned                                     | the rows that changed                                   | moves between board lanes                              |
| `reorderRow`  | a `MoveWrite[]` core planned                                     | the rows that changed                                   | manual order                                           |
| `transitions` | a signal                                                         | `[[from, to]]`                                          | which lane moves the board allows                      |

- **A function is the application's.** It may call a GET route, a GraphQL client or a local database; the library never sees how. The query reaches it with browser-only intent already resolved (`in_period` as dates, `none_of` on fixed values as `in` the rest) and with any scope ANDed in. Core's `encodeQuery` and `decodeQuery` are there if you want the page URL's format on the wire, and `validateQueryValues` checks a decoded query against the def.
- **Paging is yours.** `rows` answers a page and the cursor of the next one, `null` at the end; the library hands that cursor back in the next `RowsInput`. Keyset, offset or anything else works.
- **Functions are not plain data**, so they cannot cross from a server component to a client one: the provider module is the client boundary. Keep the functions object a module constant.

### Refusals

Any function may refuse: throw a `SourceError(code, params)`, throw anything carrying `code` and `params`, or return `{ code, params }`. The user sees the message for that code after the request, where the result would have been: the grid's status line, the count, a total, the export button or a lane. A refused rows request is said once, in the status line: the rows already shown stay, dimmed, and the count, totals and facet counts go blank. An aborted request (the user changed the query again) shows nothing.

```tsx
<FilterGridProvider
  def={ORDERS_GRID_DEF}
  server={functions}
  messages={{
    errors: {
      region_closed: "Orders in {label} are closed for the day.",
    },
  }}
>
```

An application's code is an `errors.<code>` key. Its message reads the problem's params as ICU variables, plus `code`, `label` (the field's label) and `opLabel` (the operator's label). A number in an `errors.*` message goes through `#`, `{max, number}` or a plural, as every default does: a bare `{max}` prints without grouping.

Nothing is disabled in advance because a function might refuse: the library cannot know, and the application answers. What is too expensive is the database's to say, the same way on every path: both ready-made sources send every filter and sort the def offers, the database's `statement_timeout` cancels what runs too long, and both refuse the cancelled statement (`57014`) as `query_timeout`. Neither keeps a list of indexes in the browser or the def, which would drift from the migrations and refuse on one path what runs on the other.

### Filters and sorts

The grid def's `filters` lists the grid's filters, and its `sorts` its sorts. The filter bar, filter sidebar, phone drawer and sort control compose from them; the provider takes no filter or sort defs of its own.

```ts
export const ORDERS_GRID_DEF = {
  id: "orders",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  fields: [
    { key: "created_at", label: "Created", type: "datetime" },
    { key: "total", label: "Total", type: "money" },
    { key: "rank", label: "Rank", type: "integer", hidden: true },
    // …
  ],
  sorts: ["created_at", "total", "rank"],
  filters: [
    "status_code",
    "created_at",
    { field: "customer_id", label: "Customer", control: "combobox" },
    { field: "total", operator: "between" },
    { field: "region", parked: true },
  ],
} satisfies BaseGridDef;
```

A filter def is a field key, or an object (`FilterDef`):

| Key                  | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field`              | the field key the filter is on; the field's type gives its filter type and operators                                                                                                                                                                                                                                                                                                                                                                            |
| `label`              | the control's label, over the field's own                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `control`            | the input: `text`, `number`, `date`, `select`, `combobox`, `slider` (a number field, writing between), `toggle` (fixed options as a toggle group, writing in) or `switch` (a boolean field, on means is true); a slider, toggle or switch fixes the operator it writes (`CONTROL_OPS`), and a def giving it another `operator` is refused; by default it follows the type and the field. A control the field cannot take is refused as `invalid_filter_control` |
| `min`, `max`, `step` | a slider's bounds and step, in the field's display units                                                                                                                                                                                                                                                                                                                                                                                                        |
| `operator`           | fixes the operator, and the operator menu is gone; otherwise the operators of the filter type apply                                                                                                                                                                                                                                                                                                                                                             |
| `parked`             | parks the filter under "+ Add" until the user picks it                                                                                                                                                                                                                                                                                                                                                                                                          |
| `initialValues`      | seed values when the control is first shown                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `required`           | always shown and active; cleared, it falls back to `initialValues`                                                                                                                                                                                                                                                                                                                                                                                              |

- **Order is the layout.** The pill bar and the sidebar show the filters that are not parked, in the def's order, then "+ Add filter" for the parked ones. Clear all (`clearFilters`) clears the filters and Match any and leaves the sort, grouping, search and layout. A filter with a value, from the URL say, always shows. The list of shown filters is layout state, never persisted. A field the def's `filters` leaves out is no filter, even from the URL.
- **Sorts come from `sorts`.** The Sort button lists the def's sorts the source can sort by, in the def's order, and a field's type words its directions: A to Z, oldest first, lowest first. A column header sorts by its field when `sorts` names it. A sort def is a field key; a key naming no field is dropped.
- **Offered and applied.** What the def offers is a `FilterDef` (or a key) in `filters` and a key in `sorts`; what the user has applied, in the query, is a `Filter` and a `Sort`.
- **One store.** There is no separate filters provider: filters, sort, search and grouping are the one query store, in the URL.

### Layouts

`table` (`DataGrid`), `list` (`CardList`) and `board` (`StatusBoard`) read the same query. `LayoutSwitch` moves between them and writes `?layout=list` or `?layout=board` (the provider's `defaultLayout`, `table` unless set, leaves the key out); its `onPick` tells the application of a layout the user picked, never of one a URL set. `setLayout(layout, "push" | "replace")` does it from code, `useGridLayout()` reads it. "View" names only a saved view.

`LayoutSwitch`'s `onLayoutChange` runs when the user picks a different layout there, and never on Back or Forward, a `?layout=` link or a saved view, so an application saves a remembered layout in it and passes the saved value back as `defaultLayout`. The provider reads `defaultLayout` when it mounts, so the page reads the cookie as it renders, on the server or before the provider mounts:

```tsx
<LayoutSwitch
  layouts={layouts}
  onLayoutChange={(layout) => {
    document.cookie = `orders-layout=${layout}; path=/; max-age=31536000; samesite=lax`;
  }}
/>
```

### The URL

The provider keeps the query in the URL itself, with no adapter and no router dependency.

- **One way.** A control dispatches an action, `applyAction` checks that the def can express the result, and the query store is the only writer of the URL, once per change, with `history.pushState` or `replaceState`. Nothing writes back.
- **Back steps through deliberate changes.** A filter, sort, layout or reset pushes a history entry. The search applies 400 ms after typing stops, or on Enter; the first search in a typing run pushes and later pauses in the same run replace it, so Back from the finished search returns to the page before it and never lands on a partial word.
- **Back, Forward, a `<Link>` and another script's `pushState` come in as one guarded replace.** The provider listens to `popstate` and the Navigation API's `currententrychange`, reads only the grid's own keys, and replaces the query with them; a change to the pathname or to other keys is left alone, and its own writes are not read back. A URL the def cannot hold becomes the default query and is left as it is.
- **The server renders the same grid.** Pass the request's query string as `queryString`, and the first page as `initialPage`, and the provider renders them before any script runs.
- **One URL format.** `f.<field>.<op>` (repeated per value), `match`, `q`, `sort`, `group`, `cursor`, `layout` and `edit`, through core's `encodeQuery` and `decodeQuery`.
- **Only the grid writes its keys.** Change the query or the layout through the grid's actions (`dispatch`, `setLayout(layout, "replace")`), never by writing the grid's URL keys yourself.
- `StaticFilterGridProvider` leaves the URL alone and needs no adapter. It takes the same props plus a required `queryString`.
- Two grids on one page each take a `urlPrefix`: `urlPrefix="a"` writes `a.f.status`, `a.q`, `a.sort` and `a.layout`.
- `def.id` keys the column state, the saved views and the sidebar's open state the provider keeps in `localStorage`. Pass `columnPersistence`, `viewPersistence` or `sidebarPersistence` to keep them elsewhere, or `NO_PERSISTENCE` to keep them nowhere.

- `defaultLayout` is the layout when `?layout=` names none, and the URL leaves `layout` out only when it equals it. An application that remembers a user's layout (in a cookie, say, saved in `LayoutSwitch`'s `onLayoutChange`) passes it as the default; the URL still wins, so a shared link opens as it was sent. Saved views write their layout against `table`, so a view keeps its layout when the default changes. A history entry with no `layout` key reads as whatever the default is when it is read, so when the default changes between visits Back shows the new one; an application that needs the old entry exact writes the layout into its links. An `edit=1` link with no `layout` opens the table, the only layout Edit mode runs on.

### Provider props

| Prop                                                         | Default         | Does                                                                    |
| ------------------------------------------------------------ | --------------- | ----------------------------------------------------------------------- |
| `def`                                                        | required        | the grid def                                                            |
| `rows` or `server`                                           | one is required | the client grid's rows, or the server grid's `GridFunctions`            |
| `scope`                                                      | none            | fixed filters ANDed into every read (see "Scopes")                      |
| `pageSize`                                                   | 500             | rows per page                                                           |
| `defaultLayout`                                              | `table`         | the layout shown when the URL names none; the URL still wins            |
| `editable`                                                   | none            | the fields Edit mode may change                                         |
| `editLimit`                                                  | 500             | the cells one save may hold                                             |
| `timeZone`                                                   | the viewer's    | the grid's one zone: every cell, edit and period reads wall times in it |
| `urlPrefix`                                                  | none            | namespaces the grid's URL keys                                          |
| `queryString`                                                | none            | the request's query string, for the server render                       |
| `initialPage`                                                | none            | the first page, read on the server, shown before any request            |
| `columnPersistence`, `viewPersistence`, `sidebarPersistence` | local storage   | where column state, saved views and the sidebar's open state are kept   |
| `rowPanelPersistence`                                        | local storage   | where the row panel's width and expanded state are kept                 |

## Components

`@kikstart/filter-grid-react/ui` holds the components. Each exists once and reads its grid (the query, the rows, the data source and the URL state) from the `FilterGridProvider` above it; its props carry only presentation and callbacks the application handles. Two grids on one page are two providers.

```tsx
import { DataGrid, FacetPanel } from "@kikstart/filter-grid-react/ui";

<FilterGridProvider def={CATALOG_GRID_DEF} rows={rows}>
  <FacetPanel field="category" />
  <DataGrid />
</FilterGridProvider>;
```

| Component                                                                                                            | Takes                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DataGrid`, or `DataGrid.Root` around its parts                                                                      | optionally `cells`, `rowLabel`, `onRowOpen`, `rowHref`, `rowActions` with `onRowAction`, and `rowNumbers`                                                                                                                |
| `CardList`                                                                                                           | `titleField`, `badgeField`, optionally `maxColumns`, `selectionActions` and `card`, and the row options of `DataGrid`; with `card`, `badgeField` is optional                                                             |
| `PagedList`                                                                                                          | `titleField`, optionally `badgeField` and `cells`: cards in document flow, and Load more as a `rel="next"` link that works with no script                                                                                |
| `StatusBoard`                                                                                                        | `titleField`, `detailFields`, optionally `transitions`, `selectionActions` and the row options of `DataGrid`                                                                                                             |
| `FilterBar`                                                                                                          | optionally a `label` and children: the search, the Sort and Group buttons, then the children                                                                                                                             |
| `FilterPills`                                                                                                        | optionally `activeOnly` (only the active filters, as a summary beside a sidebar) and a `label`: a pill per filter, "+ Add filter" (also the F key), Match any and Clear all                                              |
| `FilterSidebar`, `FilterSidebarToggle`, `FilterSidebarLayout`                                                        | the sidebar takes `defaultOpen` and children; the layout takes the content it pushes over; the toggle nothing. A drawer from the start edge below 48rem                                                                  |
| `FieldFilter`                                                                                                        | a `field`, optionally its filter entry `def` (from `listGridFilters`), and `head`, `actions` and `Body` to place the operator in a header row; with no `head` it shows the field's label, and a switch its own `<label>` |
| `FacetPanel`                                                                                                         | a `field` with `options`                                                                                                                                                                                                 |
| `LayoutSwitch`                                                                                                       | `layouts`, each `{ layout, label }`; `onLayoutChange(layout)`, when the user picks a different layout                                                                                                                    |
| `ExportButton`                                                                                                       | optionally `fileName` and `columns`                                                                                                                                                                                      |
| `SearchFilter`, `SortMenu`, `GroupMenu`, `CombineToggle`, `ColumnsMenu`, `CountDisplay`, `TotalFooter`, `SavedViews` | nothing                                                                                                                                                                                                                  |
| `BadgeCell`, `ListCell`, `LinkCell`, `FieldCell`, `createLinkCell`                                                   | a label and a tone, a list of items, an `href`, or a field with its value: cells for a `GridCells` map                                                                                                                   |

- **`DataGrid` is a compound.** `<DataGrid />` is the default composition: `DataGrid.Root` holding a `DataGrid.Toolbar` with `DataGrid.Status` and `DataGrid.ColumnsMenu`, then `DataGrid.Selection` and `DataGrid.Body` (with `DataGrid.Totals` when the def has totals). Compose the parts yourself to drop the toolbar, move the status under the grid or put your own controls beside it; a part outside `DataGrid.Root` throws.
- **Column state** (order, width, visibility, pin) is the provider's, kept by its `columnPersistence`; `DataGrid` and `ColumnsMenu` share it. `ColumnsMenu` renders only in the table layout, so it can sit in `FilterBar` beside the layouts.
- **An unavailable control stays reachable.** A select or input with a reason stays focusable as read-only and carries the reason as its accessible description, so the keyboard reaches it and a screen reader reads why.
- **`CardList` takes the application's card as `card`**, a `GridCard` (`ComponentType<GridCardProps>`, from `./ui`) given `{ row, title }`. `title` is the library's open element for the row (the `titleField` value, opening through `onRowOpen` or `rowHref`), placed wherever the card wants, so the card never builds its own link. The card must render it: with only `rowHref`, Enter on a card opens the row through it. A `titleField`, or without `card` a `badgeField`, that names no field shows the empty notice rather than another field's value. The card replaces the title, badge and details below the top bar; the library keeps the check and the actions menu in that bar, the card's accessible name, the virtual window (each line is measured, so a taller card needs nothing more), the columns, Load more and the empty and error states. Like `cells`, it is a component, never a render function: keep it a module constant. Without `card` the default card draws the title, the badge and the other fields.
- **`CardList` fits more cards per row as the list widens**: one below 640px of its own width, two from 640, three from 1024 and four from 1440, never more than `maxColumns` (default 4). It virtualises rows of cards.
- **`StatusBoard`** moves a card at once and saves the move; a refused move puts the card back and says why. With a reorder field, a card also moves within its lane.
- **A UI of your own** builds on the same parts the components use: core's stores, core's `./ui` behaviours (grid, board, row picker, row rail, editors) and this package's hooks.

The demo's [`/components`](https://query-grid.vercel.app/components) route places a count, a facet panel, the Sort button, the pills and the grid by hand around one client grid of sixty rows.

## Localization

Every visible string and `aria-label` comes from one ICU catalogue, `en.json` in `@kikstart/filter-grid/messages`, formatted with FormatJS. Keys are nested and kebab-case (`no-rows`, `sort-directions.text.asc`, `errors.too_long`); with no `messages` a grid renders English.

**Renamed messages.** An application that translated these keys moves its translations; an old key is ignored, never read.

- `ascending`, `descending` → `sort-entry-directions.<text|number|date|other>.<asc|desc>`, in sentence case for after a comma ("Created, newest first")
- `sort-ascending`, `sort-descending` → `sort-directions.<text|number|date>.<asc|desc>`
- `sort-by` → `sort-choices`
- `op-field` → `filter-operator`
- `then-group`, `then-group-by` → `then-by`
- `more-values` → `pill-values`
- `then-by-direction`, `active-filters`, `filters-description` → removed, with no replacement

```tsx
import fr from "./messages/fr.json";

<FilterGridProvider
  def={ORDERS_GRID_DEF}
  server={functions}
  locale="fr-FR"
  currency="EUR"
  messages={fr}
>
  <Orders />
</FilterGridProvider>;
```

```json
{
  "no-rows": "Aucune ligne.",
  "rows": "{count, plural, one {# ligne} other {# lignes}}",
  "errors": { "export_too_large": "Cet export est trop grand." }
}
```

- **An override names only what it changes.** `formatMessage` looks a key up in the application's `messages`, then in `en.json`, then returns the key. A nested provider, or `FormatProvider` around components of your own, is searched first and falls back to the provider around it. A message that does not parse, or lacks a param, falls through to English, so a bad translation never breaks the grid.
- **Plurals and numbers are ICU's.** `{count, plural, one {# ligne} other {# lignes}}` follows the locale's plural rules, and `#` or `{n, number}` groups the digits. Lists go through `Intl.ListFormat`.
- **A translation keeps the English variables.** Chip messages carry the raw operator in a `select` (`{opCode, select, other {{label} {op} {value}}}`), so a language that words one operator differently adds a branch without a new variable.
- **Check a translation** with FormatJS's verifier, which refuses a missing key, an extra key and a changed variable:

```bash
formatjs verify --source-locale en --missing-keys --extra-keys --structural-equality node_modules/@kikstart/filter-grid/dist/messages/en.json messages/fr.json
```

- **Core speaks codes, never English.** An unavailable control's reason is `{ code, field, op }`; a refusal and an unavailable total are `{ code, params }`; a chip is data. Each becomes a sentence from `errors.<code>`, and your own codes go there too. A code with no message reads as `error-fallback`.
- **The locale and the currency are the app's.** The provider takes `locale` (default `en`) and `currency`, and every count, sum, money value, date, plural and list is formatted in them. A money field's own `currency` wins. `useFormat()` returns `(key, params) => string` for your own components.
- Only English ships. The demo's [`/localized/af`](https://query-grid.vercel.app/localized/af) route is a client grid in English and Afrikaans, the Afrikaans messages a JSON file its unit test verifies against `en.json`.

## Right to left

The components follow the page's direction. Nothing is configured.

- Pinned columns, the select column and virtual rows are placed with `inset-inline-start`; the stylesheet uses logical properties throughout.
- A column resize reads the direction when the gesture starts.
- Column reorder, the roving focus and the drawer come from UI SDK and already mirror. `FilterSidebar`'s phone drawer opens from the start side.
- Every piece of text a component renders is isolated with `<bdi>`.

The demo's [`/rtl`](https://query-grid.vercel.app/rtl) route is the orders grid under `dir="rtl"`.

## Operators

A filter is `{ field, op, … }`, described by two flat tables in core: `FILTER_VALUE_TYPES` gives each op the shape of its value (`value`, `between`, `period`, `list`, `blank`), and `OPERATORS` gives each filter type its ops. A field's filter type follows from its def (an array; a choice: options, a lookup, an enum, a boolean or an id; a date; a number; otherwise text).

| Op             | Text         | Number           | Date         | Choice    | Array   |
| -------------- | ------------ | ---------------- | ------------ | --------- | ------- |
| `eq`           | equals       | equals           | on           | –         | –       |
| `neq`          | not equals   | not equals       | not on       | –         | –       |
| `contains`     | contains     | –                | –            | –         | –       |
| `not_contains` | not contains | –                | –            | –         | –       |
| `starts_with`  | starts with  | –                | –            | –         | –       |
| `ends_with`    | ends with    | –                | –            | –         | –       |
| `gt`           | –            | greater than     | after        | –         | –       |
| `gte`          | –            | greater or equal | on or after  | –         | –       |
| `lt`           | –            | less than        | before       | –         | –       |
| `lte`          | –            | less or equal    | on or before | –         | –       |
| `between`      | –            | between          | between      | –         | –       |
| `not_between`  | –            | not between      | not between  | –         | –       |
| `in_period`    | –            | –                | in period    | –         | –       |
| `in`           | –            | –                | –            | any of    | any of  |
| `none_of`      | –            | –                | –            | none of   | none of |
| `all_of`       | –            | –                | –            | –         | all of  |
| `blank`        | blank        | blank            | blank        | blank     | blank   |
| `not_blank`    | not blank    | not blank        | not blank    | not blank | –       |

| Value type | Operators            | In the query                   | In the URL                           |
| ---------- | -------------------- | ------------------------------ | ------------------------------------ |
| `value`    | eq … lte             | `{ value }`                    | `f.total.gt=500`                     |
| `between`  | between, not_between | `{ min, max }`                 | `f.total.between=100..900`           |
| `list`     | in, none_of, all_of  | `{ values }`, `null` for blank | `f.owner.in=glen&f.owner.in=_empty`  |
| `period`   | in_period            | `{ preset }`                   | `f.created_at.in_period=last-7-days` |
| `blank`    | blank, not_blank     | `{}`                           | `f.note.blank=`                      |

- **Blank.** `blank` and `not_blank` exist on a field the def marks `nullable`. A blank cell holds no value, an empty text or an empty list. `null` in an `in` list is "or blank", a choice the list shows as `(blank)`.
- **None of** on a field with a fixed list of values is intent: the URL keeps it, and before a function sees it it becomes `in` the remaining values (and blank, on a nullable field). It is not available when nothing would remain.
- **Periods.** `in_period` names Today, Yesterday, Last 7 days, Last 30 days, This month, Last month or This year, resolved to whole days in the viewer's time zone before a function sees it.
- **A negation keeps a blank cell.** `neq`, `not_between`, `not_contains` and `none_of` match a row whose field is blank.
- **A day.** On a `datetime` field a day means the whole of it.
- **Text.** `contains`, `starts_with` and `ends_with` ignore case; `eq` and `neq` compare the exact text.
- **Several values per field.** A list takes at most `maxValues` values, 20 unless the field says otherwise; in the URL its key repeats. The user's query holds up to 20 filters (`FILTER_MAX`), held where the user acts (`validateUserQuery`: the query store, the URL, a route) before a scope adds its own; a source counts none.
- **Chips** read as a sentence: `Total greater or equal R 500,00`, `Created between 2026-03-01 and 2026-03-31`, `Status any of:` with a removable chip per value.

## Field types

| Type       | Holds                        | Filter type                | In a row         |
| ---------- | ---------------------------- | -------------------------- | ---------------- |
| `id`       | a uuid                       | choice                     | string           |
| `text`     | text                         | text (choice with options) | string           |
| `enum`     | one of `options`             | choice                     | string           |
| `integer`  | a whole number               | number                     | number           |
| `decimal`  | a number with a fraction     | number                     | number           |
| `money`    | minor units, with a currency | number                     | number           |
| `boolean`  | true or false                | choice                     | `true`, `false`  |
| `date`     | a calendar day, with no time | date                       | `"2026-03-01"`   |
| `datetime` | an instant                   | date                       | an ISO timestamp |
| `array`    | a list of text values        | array                      | `string[]`       |

- **A boolean** is a choice field with the two values `true` and `false`, worded by the `boolean-true` and `boolean-false` messages.
- **A date** is a day everywhere: the URL and the row both hold `2026-03-01`.
- **An integer** shows the locale's thousands separators; `digitGrouping: false` drops them, for a number that names a row. The flag is not called `grouping`, because that word means row grouping (`query.group`, the `groups` function).
- A row value is a `GridValue`: `string | number | boolean | string[] | null`.

## Scopes

A scope is a filter the user did not choose and cannot see: the folder a file list is showing, the Bin, the collection a product list belongs to.

```tsx
<FilterGridProvider
  key={folderId}
  def={FILES_GRID_DEF}
  server={FILES_FUNCTIONS}
  scope={{ filters: [{ field: "folder_id", op: "in", values: [folderId] }] }}
>
```

- **It is ANDed into every read**: the page, the count, the totals, the facets, the groups and the export. `withScope(source, scope)` is the wrapper the provider applies, built on `mapSourceQueries`.
- **It is never the user's.** The query, the URL, the pills and the active-filter count hold only what the user picked. A scoped field has no control and no URL key.
- **It may filter any declared field**, one the def does not offer as a filter included: the user's query is held to `filters` before the scope is added, and a source holds each filter only to its field's filter type.
- **Match any is withdrawn** while a scope is set. It would OR the scope with the user's filters.
- **A scope is read once**, like the def. Give the provider a `key`, as above, when it changes.
- A scope is a convenience, not access control: the rows a user may not read are the application's functions to refuse.

## Grouping

`?group=status_code` groups the grid by one field; `?group=status_code,channel` nests a second level under it, and `?group=status_code,channel,region` a third; a fourth is refused. The Group menu's Then by sections set the levels below the first (`setSubgroup` with its `level`, 1 or 2; None drops that level and the ones under it). Only a field the def's `groups` names groups; a URL naming another is dropped, like an unknown sort. A client grid groups in memory; a server grid groups when it also supplies the `groups` function.

- **Headers** carry each group's count and every total. Past 200 groups (`GROUP_LIMIT`) the list is cut and says so. Every source keeps the same groups, by core's `GROUP_KEEP_ORDER`: the largest first, ties by value in the field's own sort order (numbers numerically, text by code point); a server source counts, orders and cuts in the database, so grouping by a free-text field never downloads a row per record. The kept groups are then shown in the field's option order, or largest first (`sortGroups`).
- **Rows** load per group: opening a group starts a row store for the query with that value added.
- **Three levels, loaded one at a time.** The Group button's menu gets a Then by section once a level is chosen, up to three; a fourth level is refused. `groups` answers one level: expanding a parent asks it again with the parent's group filters and the remaining key, so each expand is one bounded request, and a cut child level says so under its parent. Collapsing keeps the children.
- **Sums.** A group row shows each total field's sum in its own column, under a leading Group column; there is no average.

## Sorting by several columns

A sort is one list of up to three columns (`SORT_MAX` is 3): `QueryState.sort` is `[{ field, direction }, …]`, first column first. The URL holds every column (`?sort=item_count.desc,total.desc`) and leaves the sort out when it is the default order.

- **Headers show the order.** A sorted header carries its direction and, with more than one, its place. Click sorts by that column alone; Shift+click adds it as the next column, turns it, then removes it. Only a header whose field the def's `sorts` names sorts.
- **The Sort button** lists each field in `sorts` in both directions; picking one sorts by it alone. With several columns sorted, it also lists them under Sorted by, each removable. Then by is the Group button's.
- **A default order** starts the grid and comes back from Reset and the sort chip's clear.
- Actions: `setSort`, `addSort`, `removeSort`, `resetSort`.

## Export

`ExportButton` downloads the whole filtered result as CSV: the query's filters, sort and scope, every row, not the loaded pages. A client grid exports from memory; a server grid exports when it supplies `export`, which answers the CSV text for the visible columns (`ExportInput.columns`). The button shows a refusal beside it and downloads `<def.id>.csv`.

- **The cells** are plain values: money in major units, a date as stored, an option as its label, a list joined with commas. The file is UTF-8 with a byte order mark and CRLF line ends. `encodeCsv`, `formatExportValue` and `listExportFields` in core are the pieces, for a server that wants the same format.
- **An instant is written in UTC**, RFC 3339 with `Z`, whatever zone the grid shows.
- **Every source stops at the same ceiling**, 10,000 rows (`EXPORT_CEILING`): it counts up to one row past the ceiling first and refuses a larger result with `export_too_large` before reading a row, and otherwise reads every row in one request. An export is one count and one read, never a loop of pages.
- **Formula cells are neutralised.** A text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is led by an apostrophe.

## Selection and bulk actions

```tsx
function ArchiveSelected() {
  const selection = useRowSelection();
  const { clearSelection } = useFilterGridActions();
  return (
    <Button
      onClick={async () => {
        await archive(selection);
        clearSelection();
      }}
    >
      Archive
    </Button>
  );
}
```

- `useRowSelection()` is `{ type: "none" }`, `{ type: "rows", ids }` or `{ type: "matching", query, scope, count }`.
- **Everything matching is the query, never ids.** When every loaded row is selected and more match, the bar offers to select all rows that match.
- The table, the list and the board select into the provider's one selection.

## Row open and row actions

`rowHref`, `onRowOpen`, `rowActions` (UI SDK `MenuItem`s) and `onRowAction` work the same on all three layouts. Enter opens the focused row, Shift+F10 or the menu key opens its actions, and one UI SDK Menu serves the whole layout.

## Row panel

A view-only panel beside the grid for one row. Placing `RowPanel` turns it on: while it is mounted every layout opens a row there instead of calling `onRowOpen`, and a middle click or Ctrl+click still follows `rowHref`.

```tsx
<RowPanel
  titleField="number"
  cells={ORDERS_CELLS}
  footer={(row) => <EditButton row={row} />}
>
  <RowPanelLayout>
    <DataGrid cells={ORDERS_CELLS} />
  </RowPanelLayout>
</RowPanel>
```

- The def's `panel` picks and groups the fields: `[{ label?, fields }]`. Without it the panel shows every field, hidden ones included. Values draw through `cells` as the grid draws them.
- The open row is `row=` in the URL; opening pushes a history entry, so Back closes it, and moving the active cell follows it. In the table the panel shows the active row; Previous and Next step through the loaded rows.
- A row that isn't loaded (a reload, a link) is read once by key through the `row` grid function. Without `row`, such a link says the row wasn't found.
- Expand and Collapse switch between 420 and 720 px, the handle resizes it, and both persist per grid. Under 720 px of room the panel covers the grid. F6 moves between the grid and the panel; Escape in the panel closes it.

## Row reorder

With a `reorderField` (a hidden decimal column) on the def, drag any row by its handle, or press Space, the arrows and Space, to put it in your own order. Manual order is the sort `reorderField` ascending.

- **Core computes every rank; your function only writes it.** From the ranks the browser holds, `planRowMove` gives the halfway value (`placeBetween`), or with no room spreads the rows in the two units above the lower rank, reading the next page once if the neighbour or the window reaches past what is loaded. It hands `reorderRow` (or `changeLane`, for a lane change alone) a `MoveWrite[]`, `{ id, expected, rank, lane? }` with the moved row first: write each rank only if the row still holds `expected`, in one transaction, or refuse. The write is yours, the SQL source's under `edit`, or one database function behind the PostgREST source (its SQL is in that package's README).
- **Every source refuses a move alike:** a missing moved row is `unknown_row`, any other row of the list that is gone or holds another rank than `expected` `move_conflict`, a lane the transitions do not hold `transition_refused`, checked in that order, and a refusal writes nothing. Staying in the lane is no step.
- **On the board**, with a `laneField` too, the lanes are in manual order and a card dropped into another lane takes its place there.
- The grid moves the row at once; a refused move reloads the rows and says so.

## Editing

Press Edit, change cells like a spreadsheet, then Save or Cancel. Edits are drafts in the browser until Save sends them all in one call. Text cells have an editor; the other types are read-only in Edit mode. The design, its decisions and what is still to build are in [`docs/DESIGN.md`'s Editing section](docs/DESIGN.md#editing).

```tsx
import { EditableDataGrid, EditButton } from "@kikstart/filter-grid-react/edit";

<FilterGridProvider
  def={TASKS_GRID_DEF}
  rows={rows}
  editable={["title", "note"]}
>
  <EditableDataGrid />
</FilterGridProvider>;
```

- **Opt-in.** Editing is behind `./edit` in core and in React, and `EditableDataGrid` fetches the editor the first time Edit mode turns on.
- **The application decides what edits**: the `editable` prop names the fields, and a server grid's `saveEdits` checks and writes them. The key and the manual-order field are never editable.
- **All or none.** `saveEdits` answers `{ saved: true, rows }` or `{ saved: false, failures }`, each failure a cell with a code: `conflict` (with the value it now holds), `not_editable`, `unknown_row`, or a check's code.
- **Edit mode** is in the URL as `edit=1`, only on the table layout. Every query control is unavailable while it is on; Back or Forward leaves it and discards the drafts, and the grid says how many.
- **Measured.** `bun run --filter demo lag` types and tabs across rows on the production build and writes [`apps/demo/lag/lag-report.md`](apps/demo/lag/lag-report.md).

## Saved views

A saved view is a name, the grid's query string (filters, Match, group, search, sort and the `layout` key) and its column state. `SavedViews` saves the current state under a name, lists the grid's views, applies, renames and deletes them, and marks the applied one **Modified** once it differs.

- Views are kept per `def.id` through a `ViewPersistence`; the default is `localStorage`. A view's name is unique per grid, ignoring case.
- Applying a view replaces the query with a push, so Back returns to the state before it.

## Row numbers

`rowNumbers` on `DataGrid` adds a "#" column that numbers the rows in the current order, computed in the browser.

## Cells

A field renders through the layout's cell for it when there is one. Cells live apart from the def, in a browser-only `GridCells` map, and go to `DataGrid`, `CardList` and `EditableDataGrid` as `cells`. Keep the map a module constant. Without one, `render` on the field picks a ready-made cell: the formatted value, `"badge"` (toned by `tones[value]`) or `"list"` (the first three items and "+N" for the rest). `LinkCell` links only a web, mail, phone or same-site address and shows anything else as text.

## Styling

- **`@ui-sdk/core/web.css`** styles every UI SDK component the package renders.
- **`@kikstart/filter-grid-react/styles.css`** covers only the package's own elements, reading the same `--ui-*` tokens and defining none.
- **The small-screen layout is opt-in**: give a wrapper `container: qg-layout / inline-size`. The filter drawer fills the screen under a 40rem viewport with no opt-in.
- The package's own elements carry stable `qg-` classes and state attributes. The demo's [`/restyled`](https://query-grid.vercel.app/restyled) route restyles the grid by repointing tokens in 33 lines of CSS. Dark mode follows the tokens.

## Using the hooks alone

The hooks in `@kikstart/filter-grid-react` are complete without `./ui`.

| Hook                                              | Gives                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useQueryState`                                   | the query                                                                                                                                                                                                                                                                                 |
| `useAvailability`                                 | which filters, sorts, then-by columns, groups, Match any and search are available now                                                                                                                                                                                                     |
| `useCapabilities`                                 | what the def can express                                                                                                                                                                                                                                                                  |
| `useFeatures`                                     | which optional functions the grid has                                                                                                                                                                                                                                                     |
| `useRowsState`                                    | the loaded rows, paging status and any refusal                                                                                                                                                                                                                                            |
| `useCountState`, `useTotalState`, `useFacetState` | count, total and facet counts, each fetched only once something reads it; `useFacetState(field)` names the field it shows                                                                                                                                                                 |
| `useFilterChips`                                  | one entry per active filter and the sort                                                                                                                                                                                                                                                  |
| `useColumns`                                      | column order, widths, visibility and pinning                                                                                                                                                                                                                                              |
| `useGridLayout`                                   | the current layout                                                                                                                                                                                                                                                                        |
| `useRowSelection`                                 | the selection                                                                                                                                                                                                                                                                             |
| `useFilterGridActions`                            | every change: `dispatch`, `loadMore`, `setLayout`, `setEdit`, `rememberLabel`, `loadOptions`, `moveRow`, `reorderRow`, `fetchExport`, `clearSelection`, `refresh`, `patchRows`, `removeRows`, and the saved views' `saveView`, `applyView`, `renameView`, `deleteView` and `saveOverView` |

When the application changes rows outside the grid (its own form, a row delete, an agent writing data), it tells the grid with one of three actions:

- `refresh()` after a create or any other outside change: the first page and the summaries (count, totals, facets, lane counts) are read again, the requests a filter change makes.
- `patchRows(rows)` after an edit, with the saved rows the mutation returned: they replace the held rows by key and the summaries are read again, by the rule an Edit mode save follows (a row that no longer matches leaves, a row not held is not added). No page is read.
- `removeRows(keys)` after a delete: the rows leave the held rows and the summaries are read again. No page is read.

While Edit mode is on, all three wait and one `refresh` runs when Edit mode ends, so no change reads rows away from under drafts or strands a removed row's drafts. A removed row that was selected clears the selection. A grouped table and a board hold their own rows, so there each action reads that layout's groups or lanes again instead of patching them. A memory source held by the application (passed as `server`) takes the application's own writes with `writeRows(rows)`, which replaces a row by key or adds it, and `deleteRows(keys)`; a client grid given `rows` is remounted under a key when its rows change. The demo's editing grid shows `refresh` after its New row form and `patchRows` after the same form opened from a row's Edit action.

Without React at all, core is the whole model: `createQueryStore`, `createRowStore`, `createCountStore`, `listAvailability` and `applyAction` are plain functions over an emitter.

## Compared with AG Grid

AG Grid is one component that does everything inside itself. filter-grid splits the same job between three owners.

- **The browser mechanics come from UI SDK.** Virtual rows, cell focus, ranges, selection, reordering and inline editing are UI SDK behaviours, so the grid writes none of them. A few general behaviours serve every layout: one roving focus runs the header, the row picker and the board.
- **The data layer stays the application's.** AG Grid ships a server-side row model and a block cache so it can sit on any backend. filter-grid asks for the next page and keeps the rows it has; storing, indexing and caching happen behind the application's functions. Nobody needs a million rows in the browser: a user sees a screen of them, and filters, search and sort find the right ones.
- **The layouts are small.** Table, list and board are three parts over one query state, not modes of one component, and the filters, pills, facets, count and totals are parts beside them.

AG Grid took the data layer on when most applications had none of their own. Today they do, and a grid should leave that work there.

What AG Grid has that filter-grid does not: pivoting, tree data, Excel export, and years of edge cases found in production. The first three are out of scope by choice; only time gives the last.

## Decisions

| Decision                                                                                                        | Why                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One framework-free core, one package per UI framework, one source package per backend                           | Core is shared by every framework and backend, so each one is added, versioned and left out on its own; each package's `purity.test.ts` keeps React and `pg` out of core and the sources                                                                                                                                        |
| The application owns its data: rows for a client grid, functions for a server grid                              | What runs, how it is checked and how fast it is depend on the application's database and rules, which the library cannot know                                                                                                                                                                                                   |
| The grid keeps no row model or block cache                                                                      | Storing, indexing and caching belong to the application's data layer; the browser needs only the next page and the rows it has                                                                                                                                                                                                  |
| No pivoting or tree data                                                                                        | Neither fits a grid whose job is finding rows; an application that needs them needs a different tool                                                                                                                                                                                                                            |
| A missing function means the feature's control is absent                                                        | An optional feature costs nothing until the application can answer it                                                                                                                                                                                                                                                           |
| A refusal is shown after the request, never predicted                                                           | Only the application knows what it will refuse; a prediction in the browser drifts from the answer                                                                                                                                                                                                                              |
| The database's statement timeout decides what is too expensive, on every source                                 | An index list in the def drifts from the migrations and refuses on one path what the other runs; the database knows the cost                                                                                                                                                                                                    |
| A public role's limits live on the role and the API, not in the browser                                         | Anyone holding the token can send any request; only a statement timeout and a row cap bind them                                                                                                                                                                                                                                 |
| Groups are counted, ordered and cut in the database, by one order from core                                     | Cutting in the browser downloads a row per record for a free-text field, and one order makes every source keep the same groups                                                                                                                                                                                                  |
| The def's `filters` decides the filters and its `sorts` the sorts, each one list for the header and the toolbar | A column is not a filter or a sort: one grid can filter or sort by a field it does not show, or show a column nobody filters or sorts by; one list per kind keeps the two declared alike, in the order the controls show, and one entry per field keeps the header and the toolbar from drifting apart                          |
| The def's `groups` decides which fields group, never the field type                                             | Deriving grouping from the type would let every choice or text field group, with only the statement timeout guarding an expensive GROUP BY; the def's author knows which columns group cheaply, and one rule (the def lists it) covers filters, sorts and groups; the demo lists only fields it can group cheaply, no free text |
| Facets stay derived from `options`                                                                              | An options field has a short fixed list, so its facet is a bounded count; no def list is needed to keep it cheap                                                                                                                                                                                                                |
| Filters and sorts are set once, in the def                                                                      | The URL decoding, the initial state and every container need the complete set up front                                                                                                                                                                                                                                          |
| A layout is table, list or board; "view" is a saved view                                                        | One word, one meaning                                                                                                                                                                                                                                                                                                           |
| A negation keeps a blank cell                                                                                   | Not between, not contains, not equals and none of all mean "anything but", and a blank cell is anything but                                                                                                                                                                                                                     |
| What a filter means is decided once, in core                                                                    | Each source only executes core's condition, so the same filter returns the same rows from memory, SQL or PostgREST                                                                                                                                                                                                              |
| A scope is a wrapper around the data source, read once                                                          | The user's query stays the user's, and a grid under another scope is another grid                                                                                                                                                                                                                                               |
| `none_of` on fixed values and `in_period` are rewritten in the browser                                          | A function sees plain filters, and an option added later is included                                                                                                                                                                                                                                                            |
| Core sends codes and params, never sentences                                                                    | The words belong to the app's language, and only the React package knows it                                                                                                                                                                                                                                                     |
| Each component exists once and reads its grid from the provider                                                 | One way to get the data; a custom UI uses core's stores, core's `./ui` and the hooks instead                                                                                                                                                                                                                                    |
| An unavailable control stays focusable with its reason as its description                                       | A keyboard or screen reader user learns why, as a pointer user does from the visible reason                                                                                                                                                                                                                                     |
| Everything matching is selected as the query, not as ids                                                        | The ids of 620,000 rows are a query the page never needed                                                                                                                                                                                                                                                                       |
| A filter, sort or layout change is a new history entry; a typing run of searches is one                         | Back should undo the last deliberate change, never land on a half-typed search                                                                                                                                                                                                                                                  |
| URL state is the provider's own, on the History and Navigation APIs                                             | Back, Forward, a router's navigations and throttled writes need no adapter, and a page renders the same on the server                                                                                                                                                                                                           |
| UI SDK components keep UI SDK's own stylesheet                                                                  | A consumer restyles by repointing one set of tokens                                                                                                                                                                                                                                                                             |
| The package is compiled with the React Compiler and ships no `useMemo`                                          | A consumer's compiler does not reach into `node_modules`                                                                                                                                                                                                                                                                        |
| React unit tests render statically; what sits behind a popup, a click or focus is tested in Playwright          | UI SDK tests its own components and its testing guide puts popups and focus in a real browser; the e2e suite already drives saved views, export, the column and header menus and Edit mode, so a jsdom setup would test the same wiring twice                                                                                   |

## Develop

```bash
bun install
```

```bash
bun run typecheck
```

```bash
bun run lint
```

```bash
bun run test
```

```bash
bun run dev
```

The demo needs `apps/demo/.env.local` holding `FILTER_GRID_DATABASE_URL`, a direct Postgres 18 connection string (see `apps/demo/.env.example`). It serves on port 3040. Its orders grid is a server grid on `@kikstart/filter-grid-postgrest`, reading the Neon Data API from the browser with a short anonymous token the demo signs (`/api/data-token`, verified against `/.well-known/jwks.json`); its board moves go through one security-definer function, `move_orders`, which the SQL package's `printMoveFunctionSql` generates from the orders def into `apps/demo/db/migrations/0012_move_orders.sql`. `/storefront` reads every page on the server with `@kikstart/filter-grid-sql` under a read-only role: the first in the HTML, the rest through GET routes (`/api/storefront/rows` and `/api/storefront/facets`). The tasks, features and editing grids are client grids. The Data API needs `NEXT_PUBLIC_FILTER_GRID_DATA_API_URL` and `FILTER_GRID_JWT_PRIVATE_KEY` in `.env.local`, and the deployment's JWKS URL registered with Neon as the API's auth provider.

Anyone can get an anonymous token, so the browser's page size and export ceiling bound nothing; the database and the API must. The role reads only what something reads through the API: the orders views and their lookups, and the two conformance tables `test:db` reads; the storefront's `catalog_products` is read on the server as `grid_reader`, so `0014_catalog_not_anonymous.sql` revokes any grant to `anonymous` on it, and `storefront-db.test.ts` checks the list. Two settings live on Neon's side, not in this repository:

- **Statement timeout on `anonymous`**: it should be the 5 s the server pool runs the SQL source under (`DEMO_STATEMENT_TIMEOUT_MS` in `apps/demo/src/lib/pg-executor.ts`). Neon creates the role and sets `statement_timeout=3s` on it, and the project owner holds no ADMIN option on it, so a migration's `ALTER ROLE anonymous` is refused (`42501`). The Data API does not apply that role setting: a request as `anonymous` is cancelled after the authenticator's 8 s (`authenticator` and `authenticated` carry `statement_timeout=8s`), which `test:db` shows with a statement too slow for any timeout, so 8 s is the bound.
- **Maximum rows per request**: set it to 10000 in the Neon Console under the database's **Data API** > **Settings** > **Advanced settings** > **Maximum rows per request**. It caps the rows one response may hold; the PostgREST source's count is exact (`Prefer: count=exact`) with no cap, since a planned estimate can sit far under the true count (see [`docs/DESIGN.md`'s Sources section](docs/DESIGN.md#sources)). Every read the source makes fits under it: a page is at most 1000 rows (`PAGE_LIMIT_MAX`), an export at most 10,000 (`EXPORT_CEILING`) and a group read at most 201.

A migration that adds or changes a function the Data API calls needs the API's schema cache refreshed afterwards (`neon data-api refresh-schema --database neondb`, or **Refresh schema cache** on the Console's Data API page); until then the API answers `PGRST202`. PostgREST's own `NOTIFY pgrst, 'reload schema'` reached no listener on Neon's Data API when tried with `move_orders`, so the migrations do not send it.

| Script (`bun run --filter demo …`) | What                                                                                                                                                                                                                                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db:setup`                         | the schema and indexes, then the seed (620,000 orders and 30,000 customers by default)                                                                                                                                                                                                                   |
| `db:migrate`                       | the schema and indexes, one statement at a time, no seeding                                                                                                                                                                                                                                              |
| `db:write-functions`               | writes `move_orders` into `db/migrations/0012_move_orders.sql` and `edit_orders` into `0013_edit_orders.sql` from the orders def (`printMoveFunctionSql`, `printEditFunctionSql`); the demo's `test` fails when a committed file differs                                                                 |
| `test`                             | the demo's defs and its SQL builder (no database)                                                                                                                                                                                                                                                        |
| `test:db`                          | the SQL source against the database (every operator, counts, totals, facets, groups, export, refusals, the timeout, cancellation and edits), the board's move function, the Data API's groups against the SQL source's and its statement timeout, and the conformance suite through SQL and the Data API |
| `e2e`                              | the browser suite against `next start` on port 3040 (or `E2E_PORT`)                                                                                                                                                                                                                                      |
| `e2e:dev`                          | every demo page under `next dev` on port 3041 (or `E2E_DEV_PORT`), failing on any browser error, such as an instant-navigation insight                                                                                                                                                                   |
| `lag`                              | the editing lag script and the orders request timing on the production build; writes `lag/lag-report.md` and `lag/orders-timing.md`                                                                                                                                                                      |

`e2e` needs a production build (`bun run build`) and starts `next start` itself unless one is already listening; run `bunx playwright install chromium` once. Board moves write to the database, so they run after every read-only test.

## Releasing

The four packages are released together at one version by one command: `bun run release <version>` (`scripts/release.ts`). It refuses a dirty working tree, a branch other than `main`, a version that is not plain `x.y.z` or one already tagged, runs `typecheck`, `lint` and `test`, sets the version in all four `package.json` files and core's exact pin in the other three, and publishes with `npm publish --access public` in dependency order: `@kikstart/filter-grid`, then `-react`, `-sql` and `-postgrest`. Each package's `prepack` builds its `dist` and copies the root LICENSE beside it, so core is built first. A real run then commits `Release <version>` and tags `v<version>` (push them yourself); `--dry-run` runs every step except the upload and puts the bumped files back. If a step fails after the bump, it names what was published and what was not, and leaves the bump for you to finish. `bun.lock` is not touched: Bun (1.3.4) does not record a workspace package's version change in it.

1. Log in with `npm login`.
2. Check `npm whoami`, and that the `@kikstart` scope belongs to that account (`npm org ls kikstart` for an organisation).
3. Run `bun run release --dry-run <version>` and read each package's file list.
4. Run `bun run release <version>`.

Run the slower checks first too: `bun run --filter demo test:db`, `bun run build` and `bun run --filter demo e2e`.

Reasons for the tooling:

- A script, not Changesets. Changesets is the standard for versioning monorepo packages, but what it adds is a changeset file per change, changelogs and independent bumps. These four packages always share one version with exact internal pins, so it would be configured as one `fixed` group to do what the script does in a few lines: write one version into four files.
- `npm publish`, not `bun publish`. `bun publish` rewrites `workspace:` ranges, and the packages have none: core is pinned by exact version. Bun-specific (1.3.4): `bun publish --dry-run` refuses without a login, while `npm publish --dry-run` packs and reports without one, so the dry run can be checked before logging in.
- The first public version is 0.5.0: nothing was published at 0.4.0, and the API has changed incompatibly since it was set.

## Licence

MIT. See [LICENSE](LICENSE).
