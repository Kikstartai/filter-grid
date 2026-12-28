# filter-grid

A composable data grid with filters, in three view types (table, list and board), built on [UI SDK](https://ui-sdk.dev). The library does not own your data: a client grid is given rows and does everything in memory; a server grid is given your functions and calls them.

Live demo: https://query-grid.vercel.app

The demo's [`/features`](https://query-grid.vercel.app/features) route walks through the grid features (several sort columns, export, selection, row open and actions, reorder and cells) over one client grid, with a note on how to try each.

## Principles

1. **Composition from the ground up.** Instead of a data grid library beside a list library, the table, list and board are three compositions of the same parts, and filtering, search, sorting, grouping, selection and the row panel compose into each of them. UI SDK makes this possible: every view type is composed from its behaviours (virtualisation, focus, selection, drag), not built as a monolith.
2. **Agent-friendly by design.** Field, filter and sort defs are plain data an agent can generate; a refusal from the application is a code with params, shown to the user as a message.

## Features

**Grid**

- **Row data: client and server.** A client grid works in the browser; a server grid calls your functions one page at a time.
- **URL state and saved views.** The query (filters, search, sort, grouping, view type and the open row) lives in the URL, so Back undoes a change and a link shares it. A saved view keeps a query and its columns in the browser; the def can also preset views.
- **Localisation and RTL.** All text comes from one replaceable catalogue, and the grid mirrors on right-to-left pages.
- **Theming.** Styled by UI SDK design tokens, with stable `fg-` classes for anything more.
- **CSV export.** A client grid downloads its whole filtered result as a CSV file; a server grid calls your own export.

**Rows**

- **Row dragging.** Drag rows or cards to reorder them or move them between lanes.
- **Row selection.** Select rows, or everything that matches, and run bulk actions on them.
- **Row actions.** Open a row from a link or a callback, and its actions from a button.
- **Row panel.** A side panel shows the open row and steps through rows.

**Columns**

- **Column definitions.** One plain-data def sets the fields, their types and what each field can do.
- **Column sizing, moving and pinning.** Users resize, reorder, hide and pin columns. This is a per-visitor preference, never in the URL: it is kept in the browser and applied by an inline script before the first paint.
- **Column menu.** Each header has a menu to sort, filter, group, pin or hide that column.
- **Cell rendering and tooltips.** Values are formatted for the user's locale and show in full in a tooltip when cut off.
- **Calculated columns.** A column can show arithmetic on other columns of the same row, written as an expression in the def. It is display-only.

**Query: sorting, filtering, search and grouping**

- **Row sorting.** Sort by several columns.
- **Filtering.** Each type gets its own operators, and filters combine with Match all or Match any.
- **Search.** One search box matches every typed word against the chosen fields.
- **Row grouping and aggregation.** Group by nested fields, with counts, sums and a totals row.

**Editing**

- **Cell editing.** Edit text cells like a spreadsheet, then save every change at once.
- **Row editing.** Edit the open row's fields in the row panel.

**Components**

- **View types (table, list, board).** The same query shows as a table, a list or a board.
- **Filter UI.** Filters show as a pill bar or a sidebar, with a control suited to each type.
  - **Pill bar.** Each filter is a pill that opens its control in a popover; Add filter lists the rest.
  - **Sidebar.** The filters stay open in a side panel for browsing, a drawer on a phone.
  - **Controls.** Each filter uses one of eight controls, picked by its type or set in the def:
    - **Text** and **number**: a typed value.
    - **Date**: a date, a range or a period such as This month.
    - **Select**: a checklist of the field's options.
    - **Combobox**: a searchable lookup for fields with many values.
    - **Slider**: a range between bounds set in the def.
    - **Toggle**: a row of buttons, one per option.
    - **Switch**: one on/off switch.
- **Header components.** The count, search, sort, group, columns, view type, export and saved views controls are separate parts, so the header holds the ones you place.
- **Context menu.** A row's actions open from a right click or the menu key.
- **Custom renderers.** A cell, a card or the row panel's body can be the application's own component.

## Packages

Three packages, released together at one version, so an application installs only what it runs. There is one framework-free core, one package per UI framework and one per query builder; a backend is the application's, never a package.

- **`@kikstart/filter-grid`**, the framework-free core: the def and query types, the stores, URL sync and the messages. It imports no React, `pg` or Drizzle (`purity.test.ts`), but it does use browser APIs, such as the address bar and local storage. Use it alone under another framework.
- **`@kikstart/filter-grid-react`**, the React provider, hooks and components.
- **`@kikstart/filter-grid-drizzle`**, Drizzle builders for a server grid's own queries (`/pg`).

Core also has `/memory`, `/edit`, `/ui` and `/messages`; the React package has `/ui`, `/edit` and `styles.css`. The one query contract lives in core; the other packages import it and never copy it, and none names an application's domain.

## Install

```bash
npm install @kikstart/filter-grid @kikstart/filter-grid-react @ui-sdk/core@beta @ui-sdk/react@beta
```

React 19 and UI SDK `0.1.0-beta.1` or later are peer dependencies of the React package. Import UI SDK's stylesheet once at the app entry, then the package's, in that order:

```ts
import "@ui-sdk/core/web.css";
import "@kikstart/filter-grid-react/styles.css";
```

`web.css` sits in `@layer ui-sdk`; put `@layer ui-sdk;` at the top of your global stylesheet so your own rules win.

## Quick start

A def describes one grid: its fields and their types, and what each can do. It is plain data in a `.ts` file, so the server can import it too:

```ts
// tasks-grid-def.ts
import type { BaseGridDef } from "@kikstart/filter-grid";

export const TASKS_GRID_DEF = {
  id: "tasks",
  defaultSort: [{ field: "due", direction: "asc" }],
  searchFields: ["title"],
  totalFields: ["estimate"],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "title", label: "Title", type: "text" },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: [
        { value: "todo", label: "To do" },
        { value: "done", label: "Done" },
      ],
    },
    { key: "due", label: "Due", type: "date" },
    { key: "estimate", label: "Estimate", type: "integer" },
  ],
  filters: ["title", "status", "due"],
  sorts: ["due", "title", "estimate"],
  groups: ["status"],
} satisfies BaseGridDef;
```

### A client grid

Give the provider rows, an array or a promise of one, and it filters, sorts, searches, groups, counts and totals them in the browser. It works through the whole array on every change, so it suits lists of up to a few thousand rows.

```tsx
"use client";

import type { GridRow } from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import {
  CountDisplay,
  DataGrid,
  FilterBar,
  FilterPills,
} from "@kikstart/filter-grid-react/ui";

import { TASKS_GRID_DEF } from "./tasks-grid-def";

export function Tasks({ rows }: { rows: GridRow[] }) {
  return (
    <FilterGridProvider def={TASKS_GRID_DEF} rows={rows}>
      <CountDisplay />
      <FilterBar />
      <FilterPills />
      <DataGrid />
    </FilterGridProvider>
  );
}
```

### A server grid

Give the provider your functions instead. Only `getRows` is required; each of the others lights up its feature when supplied (see [Data source](#data-source)). Here `getRows` calls a GET route with the query as one JSON search param:

```tsx
"use client";

import {
  rowsQueryToSearchParams,
  type GridFunctions,
} from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { DataGrid, FilterBar } from "@kikstart/filter-grid-react/ui";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

const ORDERS_FUNCTIONS: GridFunctions = {
  getRows: async (query, signal) => {
    const response = await fetch(
      `/api/orders/rows?${rowsQueryToSearchParams(query)}`,
      { signal },
    );
    return response.json();
  },
};

export function Orders() {
  return (
    <FilterGridProvider def={ORDERS_GRID_DEF} server={ORDERS_FUNCTIONS}>
      <FilterBar />
      <DataGrid />
    </FilterGridProvider>
  );
}
```

The route reads the query back with `searchParamsToRowsQuery`, which refuses anything the def cannot answer, and answers from its own data access (`drizzlePaginate` from `@kikstart/filter-grid-drizzle/pg`, or its own): a page and the cursor of the next, or a problem `{ code, params }`. A body that is not JSON throws, and the grid shows `request_failed`. The demo's orders grid (`apps/demo/src/core/orders`) is the worked example. Keep the functions object a module constant: functions cannot cross from a server component to a client one.

### Row links

Give a view type `rowHref` and each row opens its own page. Pass the router's link component once, on the provider, so the click changes page inside the application; without `link` the row is a plain link. Turn off its viewport prefetch, or every row on screen sends a request.

```tsx
import type { GridLinkProps } from "@kikstart/filter-grid-react";
import Link from "next/link";

function RowLink(props: GridLinkProps) {
  return <Link {...props} prefetch={false} />;
}

<FilterGridProvider def={TASKS_GRID_DEF} rows={rows} link={RowLink}>
  <DataGrid rowHref={(row) => `/tasks/${encodeURIComponent(String(row.id))}`} />
</FilterGridProvider>;
```

### Content security policy

The grid renders a small inline script that applies a saved layout before the first paint. If your policy allows scripts by nonce, pass the request's nonce to the provider:

```tsx
<FilterGridProvider def={TASKS_GRID_DEF} rows={rows} nonce={nonce}>
```

### Your own layout and UI

Two grids on one page are two providers. Every component in `@kikstart/filter-grid-react/ui` reads its grid from the provider above it, so you place only the ones you want, where you want them. For a UI of your own, use the hooks with core's stores and `./ui` behaviours.

### Refusals and messages

Any function may refuse by throwing a `SourceError(code, params)` or returning `{ code, params }`. The user sees the `errors.<code>` message where the result would have been. Every sentence comes from core's `./messages` catalogue (English built in) or the provider's `messages`, which may override any key and add your own codes. The provider's `locale` and `currency` format every number, sum and date.

### State, the URL and storage

The grid's state is `{ query, layout }`. `useGridState()` reads, sets and watches it; `initialState` seeds it, so the server and the hydrating client render the same grid, and `initialPage` gives the first page.

By default the query lives in the address bar, with no router dependency. On the server, turn the request's query string into the first state with core's `readGridQuery`. Change the query only through the grid's actions, never by writing its URL keys. A grid that must not touch the address bar passes its own `GridUrl`:

```ts
import type { GridUrl } from "@kikstart/filter-grid";

function createMemoryUrl(initial = ""): GridUrl {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    write: (query) => {
      current = query;
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}

<FilterGridProvider
  def={TASKS_GRID_DEF}
  rows={rows}
  url={createMemoryUrl()}
  initialState={{ query: readGridQuery(TASKS_GRID_DEF, queryString) }}
>
```

The layout and the saved views live in local storage by default, and a saved layout is applied before the first paint. To keep them elsewhere, pass a `storage` adapter: `load()` returns them (or a promise of them) once, and `save()` is called on each change. To avoid a shift with your own storage, read the saved layout on the server and pass it as `initialState.layout`; the cost is that the page is no longer static.

## Design

How filter-grid works now, as short rules. A change that alters a rule updates it here in the same change.

### Rules

1. **Core decides every rule, once.** What a filter means, order, blanks, time, what may be edited or moved and which filters are offered are decided in core; the memory source and the React package only carry them out. A rule stated in two places in the library is a bug.
2. **The library owns no data access.** Storage, indexes, caching, limits and timeouts are the application's, behind its `GridFunctions` or in the array it passes; `packages/` opens no connection and holds no write, auth, route or database error code. `filter-grid-drizzle` builds a request's filters, search, sort and cursor as Drizzle conditions and order terms, and its reads run them on the database and table the application passes.
3. **One user action, a fixed few requests.** Never one per row, group, lane or selected value; if a backend cannot answer in one request, the design changes.

### What the grid owns

- **UI SDK owns the browser mechanics:** virtualisation, cell focus, ranges, selection, roving focus, drag reorder, transfer between lanes and inline editing. Core's `./ui` composes them into the grid's behaviours (the sheet, header row, column resizer, card virtualizer, board, row picker), so another framework binding reuses them; React only drives them.
- **The grid owns the query and the browser's half of loading:** one query model, the stores that follow it, three view types and Edit mode; of loading only the next page to ask for, the rows it has, and when they are stale. It never holds a row model, a block cache or more rows than the user can reach.

### Define

- **The def.** One per grid, plain data in a constant ending in `_GRID_DEF`. `BaseGridDef` holds `id`, `key` (default `id`), `fields`, `defaultSort`, `laneField`, `totalFields`, `searchFields`, `filters`, `sorts`, `groups`, `reorderField`, `panel`, `views` and `yearStart`. `validateGridDef` refuses a def a source cannot serve when the source is made.
- **One list per kind.** The def's `filters` is the one place a field becomes filterable, `sorts` sortable and `groups` groupable, in the order the controls show them; a column is not a filter or a sort.
- **Groups are listed, not derived.** `groups` names only fields `isGroupField` accepts (choice or text, a lookup `id`, never an `array`), else `invalid_group_field`; absent, nothing groups. Because the def's author knows which columns group cheaply, and the statement timeout alone would guard an expensive GROUP BY.
- **Field keys.** One lowercase name (`FIELD_KEY`), since it is a URL key; else `invalid_field_key`.
- **Calculated fields.** A field with an `expression` is worked out in the browser from the stored fields of its row, as plain data because an agent-written def cannot ship a function. The language is `[key]` references, number literals, `+ - * /`, unary minus and brackets, read once per expression by a small parser in core; no expression library, because four operators do not need one. Its `type` is `integer`, `decimal` or `money` (else `invalid_expression`), and every reference names a stored number field, so there is no chaining (else `invalid_expression_field`). It is never queried: naming it in `filters`, `sorts`, `groups`, `totalFields`, `searchFields`, `defaultSort`, `laneField`, `reorderField`, `key` or a preset view is `invalid_calculated_field`; a panel section may show it. It is never editable.
- **One value per cell.** `getFieldValue` gives every place that shows a value (cell, card, row panel, row label, copy, the memory source's CSV) the stored value, or the calculated one worked out from the row; in Edit mode a calculated cell is worked out from the row with its drafts laid over it. A blank operand, a division by zero or a result too large is no value, and an `integer` field rounds to a whole number. Money stays in minor units, so an expression multiplies or divides money by a count.
- **Operators.** `FILTER_VALUE_TYPES` gives each op its value shape (`value`, `between`, `period`, `list`, `blank`), `OPERATORS` each filter type its ops; a field's filter type follows from its def. `blank` and `not_blank` need `nullable`.
- **Default operators.** A date offers in period, between, on or after, on or before and the blanks; a choice offers only `in`, with blank as a "(blank)" item in the list when the field is nullable; a list field keeps `in`, `none_of`, `all_of` and `blank`. A filter def's `operators` narrows its field's list to an ordered subset, and that list alone drives the capabilities, the operator menu and the URL check; the operator menu shows only with two or more.
- **Filter defs.** A filter is hidden until added unless its def says `shown: true`; a required or active filter always shows.
- **Periods.** A date filter's `periods` lists built-in keys (one table in core), relative periods (`{ key, unit, from, to, untilToday? }` in whole days, weeks, months, quarters or years) and fixed periods (`{ key, first, last }`); absent, it offers the built-ins. Weeks start on Monday and the def's `yearStart` (month 1–12, default 1) starts quarters and years. The URL holds only the key, labels come from `periods.<key>` in the messages, and `validateGridDef` refuses a bad entry with its own code.
- **The query.** `QueryState` is `filters`, `combine` (`and`, `or` for Match any), `search`, `sort` (1 to 3), `group` (0 to 3) and `cursor`. Values travel as strings; `null` in a list means blank; a list holds at most the field's `maxValues` (default 20).
- **Blanks and text.** Not equals, not between, not contains and none of keep a blank cell unless blank is listed. `contains`, `starts_with` and `ends_with` ignore case; `eq` and `neq` compare exactly. On a `datetime` field a day means the whole day.
- **Literal filters.** Before a grid function sees them, `in_period` becomes a `between` on the grid's calendar, so a period moves with today, and a day or local time on a `datetime` field becomes instants in the grid's zone.
- **Filters read as SQL.** A test of a missing value is unknown, and a row is kept only when its filter is true; the memory source tests rows directly and `filter-grid-drizzle` prints the same filter as a Drizzle condition.
- **Validation.** `validateFilterOps` and `validateQueryValues` return a `Problem` (`{ code, params }`); an abort is never a problem. The browser falls back to the default query on a URL that fails them, including an operator or period key the filter does not offer.
- **The URL codec.** `encodeQuery` and `decodeQuery`: `f.<field>.<op>=<value>` (repeated per list value, `_empty` for blank, `min..max` for a pair), then `match=any`, `q`, `sort`, `group`, `cursor`; defaults are left out. Decoding is forgiving and validation decides. The URL state (`url-state`) adds `view-type`, `edit` and `row` beside them.

### Act

- **Capabilities.** `listGridCapabilities(def)` says what the URL may hold and what an action may produce: operators per offered filter, sort and then-by fields, group fields, search fields, `combineOr` and `holdsAllRows`. `applyAction` refuses a result the contract cannot express.
- **Availability.** `listAvailability` marks a control unavailable only for a reason the browser knows for certain (`edit_mode`, `unavailable`). A feature whose function is absent has no control at all.
- **Scopes.** `withScope` ANDs fixed filters into every read, never into the query, URL or pills, withdraws Match any and drops the scoped fields from the filters and groups. A new scope is a new provider under a `key`. It is a convenience, not access control.
- **Manual order.** Only core computes ranks: `planRowMove` plans a `MoveWrite[]` (the moved row first) halfway between neighbours, or spreads a two-unit window when there is no room, from the rows the grid holds, reading one more page only when the window reaches past them.
- **A move is `moveRow(intent)`**, one request: the intent names the row (`key`), its new `lane` only on a lane change, the rows it lands `after` and `before` in the shown order, and the `writes` core planned. The application decides storage and may ignore `writes` for an ordering of its own; the move checks are the application's. The memory source applies `writes` under an expected-rank check.
- **One move queue.** The table and the board save through one `MoveQueue`, so a move is planned only after the one before it is saved and patched in; a refusal or `move_conflict` reads the rows again.

### Data source

- **A client grid** is given `rows`, an array or a promise of one; `createMemorySource` runs the whole contract over it in the browser and supplies every function.
- **A server grid** is given `GridFunctions`: five reads, `getRows`, `getLanes`, `getOptions`, `getRow` and `export`, and the writes. `getRows` is required: a request is the query, a `limit` (0 asks for no rows), and `includeCount` and `includeTotals` to answer the count and totals beside the rows; a request whose `group` is not empty asks for that group level, the group path already in its filters. `getLanes` answers every lane asked for with its first page, its count when the request says `includeCounts`, and the transitions when it says `includeTransitions`. Each other function lights up its feature only when supplied; without `getLanes` there is no board. A field's declared options are answered from the def, so `getOptions` serves only open fields.
- **The cursor is opaque.** A server grid's `getRows` returns its next cursor as a string and the grid hands it back unread. The memory source keeps its own; `filter-grid-drizzle`'s `toPage` writes one and `buildCursor` reads it back.
- **Queries in the URL.** A GET read carries its query (`RowsQuery`, `LanesQuery`, `OptionsQuery`) as one JSON value in the `query` search param: `rowsQueryToSearchParams` and `searchParamsToRowsQuery`, with the lanes and options pairs beside them. The reader checks the query's shape and holds it to what a source can read before any SQL is built, and refuses anything else. The page's own address keeps its readable keys (`encodeQuery`); a read's query does not reuse them, since that form merges two list filters on one field.
- **Search.** At most eight words; a row matches when every word matches some search field. Text and choice fields match by containment ignoring case (a choice by its stored value); a number field matches a word that parses as that number, by equality. It is printed one OR group per word, so each field's own index serves it.
- **Refusals.** Any function may refuse by throwing or returning `{ code, params }`. The store keeps what it had and holds the problem, shown after the request, never predicted, because only the application knows what it will refuse or what is too expensive; the library keeps no index list.
- **Groups are cut by the source.** Past `GROUP_LIMIT` a `groups` answer keeps the groups `GROUP_KEEP_ORDER` picks (largest first, ties in the field's own sort order, blank after an equal count), because grouping a free-text field in the browser downloads every row. `sortGroups` only orders the kept ones for display.
- **The count has no policy.** The library shows the count `getRows` answers: no cap, no estimate. A refused count shows as "Count unavailable".
- **Browser bounds.** `pageSize` (default 500), `editLimit` (default 500) and `editable` are provider props; see Limits under Sources for the rest.

### Store

- **Stores** live outside React, each `get`, `set` and `subscribe`, with one-way flow: action, store, followers, layout; store to URL.
- **The query store** holds the query, the view type, Edit mode and how the last change writes history, nothing loaded. It normalizes any query it is given, falling back to the default, and caps filters at `FILTER_MAX`.
- **Required filters** are put back by a completion step in the same change, so Reset or a cleared chip never drops one.
- **Batches.** A change touching several parts of the query is one `batch` action, emitted once: one URL write, one load, one history entry.
- **Navigations are a `replace`, not an action.** Back, Forward, a link or a pasted URL enters as one guarded `replace` of the whole state, because it must work in Edit mode (Back discards drafts) and set the view type too, where every action is refused.
- **Followers load on demand.** Each follower calls the application only while something reads it (`subscribeOnDemand`), aborts the request it replaces, and stops a microtask after its last reader leaves, so a view type switch does not abort and re-ask a page.
- **Rows.** `RowStore` loads cursor pages; a refused page keeps the rows it had. A server grid's summaries wait for its first page (`settled`) and take the parts it carried; a part it left out is read on its own. A summary request is aborted once every summary waiting on it has stopped, and a refused or aborted one is never reused.
- **Groups.** `GroupStore` loads the first level's headers, then one level per expanded parent, and a row store per open leaf; `toGroupLayout` and `resolveGroupMore` decide what an open group shows, in core. `BoardStore` reads every lane's first page, every lane's count and, once per source, the transitions in one `getLanes` request; a move recounts with one `getLanes` that asks for no rows, only the latest recount writes and none after the board stops, and each lane then pages alone.
- **Summaries.** Count and totals ride on the first page: the row store asks its first page a microtask after a change, including the summaries waiting on the same filters, so a filter change with both shown is one `getRows`. A summary the page did not carry, one read again after a write, or one on a grouped or in-memory grid asks on its own, both parts in one `getRows` with no rows. `LabelStore` gathers unknown lookup values over one microtask and asks `getOptions` once per field.
- **Saved views** are a name and a `GridState` (the query, with Edit mode off and no open row, and the layout); applying one is a push that restores the query and the columns. Names are unique per grid ignoring case, and the applied view reads Modified once the grid differs.
- **Preset views** are the def's `views`: an id, a label and the query's own filters, Match any, sort (else `defaultSort`) and search, because an agent writes a grid's offering as data, and views from storage are per-user, renamable and deletable. `validateGridDef` refuses one as `invalid_view` by the URL reader's rule against what the def offers; a preset the source cannot answer is left out of the list.
- **A preset is read-only.** It is never saved, renamed, deleted or saved over; "Save current view as" from one makes a saved view. Applying one is a push in the current view type and leaves the columns alone, and it reads Modified only when the query differs, because the view type and column state belong to each user.
- **The applied view** is `{ type: "preset" | "saved", id }`, so a preset never matches a saved `view-N`. On load and after Back or Forward it is the first preset, then saved view, the query matches, or none.
- **No preset counts.** Presets show no row counts and none is hidden when empty, because that is one count request per preset (N+1); a preset adds no request.

### Provider

- `FilterGridProvider` calls core's `createGridStores` once, which builds every store, the actions, the meta and the storage sync, and holds one in-memory `GridState`, `{ query, layout }`: the query is the query store's (filters, search, sort, grouping, the view type, Edit mode, the open row) and the layout is the column, sidebar and row panel stores'. `useGridState` reads, sets and watches it. Two adapters decide where it lives: `url` (a `GridUrl`, by default `createBrowserUrl` on the address bar) holds the query, and `storage` (a `GridStorage`, by default local storage) holds the layout and the saved views, never the query.
- A client grid also takes `transitions`, which seed its board, so the lanes draw at once without asking for them, and which its memory source checks. The React components only subscribe and render.
- Core owns the group and board stores' lifetime: the grid state's `groups` and `board` slots key a store by the query (the query without its cursor; the lane queries) and make a new one when the key changes. `DataGrid` and `StatusBoard` read their slot and render its store under its key; a slot's `get()` answers the store only while one of them reads it, so a refresh reloads only a mounted grouped table or board.
- **View type default.** The query's view type is `table`, `list` or `board`, keyed `view-type` in the URL. `?view-type=` wins; else `defaultViewType` (default `table`), which the URL omits. A saved view is written against `table`. An `edit=1` link opens the table, the one view type Edit mode runs on.
- **Outside changes.** `refresh()`, `patchRows(rows)` and `removeRows(keys)` tell the grid about rows changed elsewhere; a grouped table or a board reloads instead of patching. In Edit mode they wait and one refresh runs when it ends, because refusing would lose the change and applying it would move rows under drafts.
- A dropped row that was selected clears the selection, and so does a refresh of the flat table or the list that no longer holds one; a grouped table and a board keep theirs through a refresh, because a closed group holds no rows to check against. Everything matching stays selected through a refresh. A held memory source takes its own writes through `writeRows` and `deleteRows`.
- **URL sync.** The query store is the one writer of its `GridUrl`, which reads and writes the grid's own query string and reports a change from outside. The default adapter reads the address bar itself on the History and Navigation APIs, with no router adapter, and an application may pass its own (in memory, a router's). The store writes a push at once, a replace throttled to 250 ms. A grid owns only its own keys; `urlPrefix` namespaces two grids on a page. It answers an entry change in a microtask, never inside the history call that changed the entry: a router may make that call from a React insertion effect, where a write or a store update is an error. A waiting replace moves to a new entry at once and starts a fresh interval, is dropped by Back or Forward, and gives way to another writer's replace of the grid's keys; a router's replace that echoes the grid's last write changes nothing, so it neither undoes the throttle nor restores an older state.
- **Server render.** The stores start from `initialState` (a partial `GridState`) and `initialPage`, so the server and the hydrating client render the same. A page whose grid follows the URL reads `searchParams`, turns them into `initialState.query` with `readGridQuery` and hands it to the provider inside its `Suspense`; the static shell keeps the header and skeleton, and a link with filters paints them on the first frame. It never reads a cookie or header. On mount the URL adapter's query wins, and an address holding none of the grid's keys stands for `initialState.query` when one was given, on load and on Back; the grid writes the address only on the next change, since writing on mount would rewrite an entry a router restores on Back. A stored layout wins over `initialState.layout`.
- **Search history.** A typing run is one history entry: the first applied search pushes, later ones replace. The run ends on Enter, blur, a view type or Edit-mode change, or any other action. A clear pushes, so Back can return to the search.
- **Persistence.** The storage adapter is loaded once, synchronously when `load` returns a value, so a client navigation renders the saved layout at once, and after the first render when it returns a promise; nothing is saved before it has loaded. A change saves the layout and the views, column changes debounced. Default storage keeps each part under `filter-grid:<id>:<part>` (`columns`, `sidebar`, `row-panel`, `views`).
- **Saved layout before paint.** With the default storage the layout parts (columns, sidebar, row panel) are applied before the first paint, by the inline-script pattern in Next.js's "How to prevent flash before hydration" guide; the grid never takes a default read from a cookie, such as a `defaultLayout` or `defaultOpen` fed from `cookies()`. While the server snapshot is in force, the provider renders one inline script, the same text for every grid, with a `data-filter-grid` plan of its def's fields, the parts to read and its address key. It reads its grid's entries (nothing stored sets nothing, so `initialState.layout` holds), normalises them against the def's current fields (a saved column for a removed field is dropped, a field added since gets its default), and sets per-grid CSS variables on `:root` (`--fg-<id>-<key>-<w|o|s|pin|p|d|b|h|g>` and `--fg-<id>--<cols|pinned|sidebar|row-panel>`, with any character of `<id>` or `<key>` outside `[a-zA-Z0-9-]` escaped). The script is `createPersistedLayout`'s own source, the same rules the stores use, so the two never disagree; that is why it references nothing outside itself, and the build freezes it to a string. The static HTML carries every field, hidden ones included, each styled `var(--…, default)`, with CSS `order` for position, so the static shell costs each grid one inline script of about 8 KB with its plan, and a few hundred bytes of styles, the first paint runs that script once, and no request is read. Hydration renders the same defaults, then switches to the real state in a layout effect, before paint, after which DOM, tab and screen-reader order follow the saved order. A grid given its own `storage` reads no part in its script: the application passes `initialState.layout` from its server render. Under a content security policy the provider's `nonce` lands on the script; in development the grid warns once when the page's scripts carry a nonce and the provider got none.
- **View type before paint.** A static page renders without the address, so the grid's script also reads its own view type key (`getViewTypeUrlName`, prefix included) from `location.search`, whatever its storage; a grid given its own `url` adapter reads none. When the view type it names is not the one the server rendered (an address naming no view type stands for the default, or for the table when it turns Edit mode on, and one holding none of the grid's keys for `initialState.query`'s, as the URL sync reads it), it sets `--fg-<id>--<frame|pending|switch|sort>`: each view type's frame is `display: none`, the `ViewTypeSwitch` is `visibility: hidden`, and a `LoadingDots` placeholder shows in the frame's place; the Sort button is `display: none` too when the address names a board in its manual order, judged on the server's query, so a list and a sortable board keep Sort. The provider clears them in its layout effect right after it reads the address, before paint. CSS cannot match a per-grid attribute name, which is why these are per-grid variables read by inline styles, like the saved layout's.

### Components

- Each component exists once and reads its grid from the provider; its props are presentation and the application's callbacks. Built entirely on UI SDK, with no native `<select>` or date input and no table library.
- **A component owns its behaviour and its frame.** What it draws for a row or inside a container is the application's: it takes a component (`card`, `body`) or children, and draws a default built from the def when given none. `FilterBar` with children draws only them; `FilterSidebarLayout`'s `panel` fills the sidebar and its phone drawer, built from `FilterSidebarHeader` and `FilterSidebarSections`, while the frame keeps the open state, the drawer and the edit lock, and holds which filters show for its parts.
- **Unavailable controls** stay focusable as read-only and carry their reason as a description.
- **Refusals** show where the result would be. A refused rows request is one alert in the grid's status; the previous rows stay dimmed, and the count and totals go blank.
- **Filters.** `FieldFilter` is one control per filter def: a head row (label, operator menu, actions) then the value editor. Which filters are offered, shown and seeded, and how inputs normalize, is core's (`listOfferedFilters`, `listShownFilters`, `seedGridFilter`, …); React only renders it.
- **Seeds.** A seed uses the def's operator, else the first allowed one whose value holds the initial values whole, not the control's usual operator, because initial values are written for an equality. No initial values seed nothing, so Add filter never starts on "is blank".
- **Choice lists.** A choice filter is a checklist without counts, searchable past `CHOICE_SEARCH_FROM` options, with a Clear action that removes the filter while values are ticked. A filter's lists, the checklist and a date filter's periods, drop UI SDK's listbox border, padding and background (`fg-choice-list`, `fg-periods`) in the popover, which already draws a border round the control, and in the sidebar and drawer, whose sections divide the filters, because UI SDK has no borderless listbox variant; a `FieldFilter` an application places elsewhere keeps the listbox look. A lookup's combobox list keeps its border: it floats in its own layer past the popover's edge.
- **Lookups load on open.** A lookup filter asks `getOptions` when its list first opens, then as the user types, because options never opened are requests no one reads.
- **The table.** `DataGrid` is a compound (`Root`, `Toolbar`, `Status`, `ColumnsMenu`, `Selection`, `Body`, `Totals`) over one virtual list. Cells render as plain elements under a row part; an application's cell comes from `cells`, never the def. A group header draws its value with the grouped field's cell, as AG Grid does, given a row that holds only that field, beside its toggle because a cell may hold a link; the toggle keeps the text label as its name, and a group the source labels keeps its text.
- **Manual-order handle.** It sits at the start of the first visible column's cell, before the value, as AG Grid's row drag does; the table has no column of its own for it. Pressed under another sort, it switches to manual order and loads one first page; it never pages on to find the row. It shows on the row under the pointer or when it has keyboard focus, and always without hover; while a row moves only that row's handle shows. The row being moved lifts (shadow, primary outline and tint) and moves live, so it is its own drop marker. Like any link or button inside a cell, its presses, keys and double clicks are its own and never reach the sheet's cell handling. Before hydration the default first column's cell carries the handle and every other cell an empty box of its size, and the layout script's `g` variable shows only the saved first column's, so a saved column order paints without a shift; that costs the static shell one small empty element a cell and the first paint nothing.
- **Selection** is core's `SelectionStore` for every view type. Everything matching is selected as the query, never as ids.
- **Select all.** The table's header and the start of the line above the list's cards hold one box, always shown, that ticks the rows loaded so far; pressed when all of them are ticked, it clears them. Core's `readSelectAll` says whether it is off, partly on or on. A page loaded later is not ticked, so the box turns partly on, unless everything matching is selected.
- **List and board.** `CardList` fits one to four cards per row, and the server-rendered `PagedList` fills its row with cards of at least 16rem; `PagedList` loads its next page when its Load more link comes within half a screen of the viewport's bottom, one page per settled page until the screen is filled, and never while a page has failed; the link stays in the HTML as the no-script next page and the retry; in the table and `CardList`, which load on scroll, a later page that fails shows its message with a Load more button that asks for that page again; `maxColumns` caps the cards per row in both; `CardList`, `StatusBoard` and `PagedList` take a `card` that replaces the card body and renders `title`: the row's open element, or in the paged list, which opens no row, the title value as the heading. The library keeps the card's frame, check, actions, focus and moves. `StatusBoard` holds lanes with drag and keyboard moves and a count per lane; each lane's virtualizer measures its cards, so a card is as tall as its content, and a drag drops in the slot nearest the dragged card's middle, taken from where the pointer grabbed it and the card's own height, with the other cards read as if it were lifted out, so a drop does not depend on where the dragged card sits mid-drag and pointing at a neighbour's middle takes its place. The board places a pointer drag itself after UI SDK's transfer does, because the transfer reads live boxes that include the dragged card and has no option for its drop slot.
- **Selection shares the line above the rows.** In every view type the selection bar and the line directly above the rows share one stacked cell (`SelectionCell`, `fg-selection-cell`): the table's toolbar (`DataGrid.Selection` goes inside `DataGrid.Toolbar` as a direct child, which the toolbar lifts out of its row), the list's status line, beside its select all box, and the board's help line. The one not in use is `visibility: hidden`, so the cell is always as tall as the taller of the two and selecting or clearing never moves the rows. A cell too narrow for one line gives the offer of every matching row a line of its own, held empty until the offer is made while core's `mayOfferMatching` says it can be, and the sentence that everything matching is selected takes that line. With a selection the bar wins; a board's move error shows again when it clears.
- **Board drags.** The whole card is the drag handle, its title included: a press on the title that moves past UI SDK's 3 px threshold drags, one that lifts first is a click that opens the row. The check and the row actions button never start a drag. Card text is `user-select: none` and the card refuses native drags, so a drag never selects text or drags a link.
- **Closed lanes.** While a card moves, by pointer or keyboard, each lane the transitions refuse it carries `data-closed` and is dimmed; its own lane is never closed. The lanes keep their list role and name.
- **View type switch.** `ViewTypeSwitch`'s `onViewTypeChange` reports only a view type the user picks there, so Back, a shared link or a saved view never overwrites a remembered one.
- **Row open and actions** work alike on all three view types: Enter opens, Shift+F10 or the menu key opens actions, one Menu per view type.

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
- **Loading is three pulsing dots.** Every wait (first rows, the next page in the status line, a group's rows, the board's lanes, the row panel) shows `LoadingDots`, a `fg-loading` element with `role="status"` and the message as its accessible name, never visible text; it holds still under reduced motion. UI SDK has no spinner, and a placeholder that mimics rows has to be kept matching every view type.
- **The status line shows only what the visitor waits for or must act on:** a load error, the next page loading, a refused reorder. The rows and pages loaded, the selection, the active cell and the range are hidden `data-status` elements with `data-value`, never text, because a production page carries no readout about the grid.
- **Layout variables in the stylesheet.** `aside.fg-sidebar` reads `--fg-sidebar-display` and `.fg-row-panel-slot` sets UI SDK's `--resizable-panel-size` from `--fg-row-panel-width`, so the saved sidebar and panel width hold before hydration.
- **Toolbar triggers.** The toolbar renders both the sidebar's panel and drawer triggers and CSS shows one, so hydration never swaps the button under focus. `ColumnsMenu` renders only in the table view type.

### Editing

- Editing changes nothing the query can express; it loads only in Edit mode, behind `./edit`, and a read entry point never reaches an edit module.
- Edit mode (`edit=1`) runs only on the table, never grouped, and only with `editable` fields and `saveEdits`; every query control is then unavailable (`edit_mode`) and only a navigation moves the query.
- **One save step.** Core's `saveDrafts` sends the drafts, marks refusals and conflicts, patches the saved rows and reloads the summaries for both the grid's Edit mode and the row panel, so the two never disagree on a save.
- **Drafts until Save,** not a save per cell, because typing never waits on the network, Cancel is clean and conflicts are checked once. Save sends every draft in one `saveEdits` call, all or nothing, and patches the answered rows in.
- A cell edit is `{ id, field, value, expected }`; a conflict answers `current` and offers Keep mine and Take theirs, for one cell or all.
- `validateCellValue` sits in core and runs in the browser and in the memory source; a malformed save or more than `editLimit` cells refuses the whole save. A server grid's save checks are the application's.
- Only `text` has an editor (`EDITOR_TYPES`); other fields are read-only and say why when edited. The key and the manual-order field are never editable; the lane field is editable where listed, under the lane step check.
- `resolveEditAvailability` is the one rule, and one mode state feeds the button, the bar and the grid.
- Leaving Edit mode, moving the query or grouping discards the drafts and says how many; a link to another page asks first; closing the tab gets the browser's warning.
- Typed numbers use the locale's decimal mark and accept a group mark only before a full group, so `1,5` in English is refused.
- Every key follows Excel, Google Sheets or Airtable; ranges, Ctrl+A and paste stop at the last loaded row.
- The editors are built one at a time, each approved by the user in the running demo before the next.

### Row panel

- `RowPanel` and `RowPanelLayout` show one row beside any view type, view-only. The open row is `row=` in the URL, never part of a saved view; in the table the panel follows the active row. Placing `RowPanel` is the switch; while mounted it takes over row open.
- **`RowPanel` stays view-only** for a grid whose changes come through the application's own form, opened from the panel's footer; `EditableRowPanel` is the opt-in.
- The def's `panel` sections pick the fields of the default body (`invalid_panel_field`); values draw through `cells`. An application's `body` replaces the sections, built from `RowPanelField`s, each the field's label and value, or its editor in an editable panel; the header, notes and footer stay the library's.
- The panel takes the row from the loaded rows, and only when it isn't loaded reads it once through `getRow(key, signal)`. `getRow` is its own function, because a key filter on `getRows` would need every def to offer the key as a filter.
- A row the query no longer matches stays, marked as not in these results; a missing one reads as not found.
- F6 moves between the grid and the panel; Escape closes it. Under 720px of container the panel covers the grid.
- **Editing one row.** Placing `EditableRowPanel` (`./edit`, the same props) instead of `RowPanel` is the switch, so the def stays plain data. Its Edit button shows when a panel field is editable by the grid's rules (`isFieldEditable`), in every view type and while grouped; core's `createRowEdit` runs it, loaded as the `edit/panel/` chunk on the first press.
- Editors are UI SDK form components (`Field`, `Input`), not the grid's cell editors, because a panel field is a labelled form field. Read-only fields show a lock with their reason.
- Drafts are saved with one `saveEdits` through `saveDrafts`; Ctrl+Enter saves. Escape drops a field's typing, then cancels, asking first when there are drafts. Conflicts and refusals show on the field, with Keep mine and Take theirs.
- **Never alongside Edit mode.** The grid's Edit mode hides the panel and keeps its row; while the panel holds drafts the grid's Edit button is unavailable. One editor at a time, because two draft sets could save over each other.
- While the panel holds drafts it keeps its row: Previous, Next, Close and a row open ask first (Keep editing, Discard, Save), and the active cell moving in the grid does not move it. A navigation that changes the open row or turns on Edit mode discards the drafts and says how many. Panel editing is not in the URL.
- **Row links.** A view type's `rowHref` makes each row's open target a link, drawn with the provider's `link` component: the application's router link (`next/link`'s `Link`), default a plain `<a>`, so the library imports no router. It is read from the current props, like `messages`. The application's link prefetches on intent or not at all, never on entering the viewport, so a page of rows sends no request per row. A mounted `RowPanel` takes the plain click; a modified click follows the link.

### Sources

The memory source and the Drizzle builders are held to the same answers on every rule below by conformance cases, which run on memory in the unit tests and on Drizzle in `test:db`. An application's own queries outside the builders may drift.

- **Text order:** Unicode code point (`pg_c_utf8`), not ICU, because the browser's and the server's ICU versions differ.
- **Blanks in a sort:** last ascending, first descending; empty text is ordinary text. A list field never sorts.
- **Case:** Unicode simple lowercase (`foldCase`), as ILIKE under `pg_c_utf8`.
- **Time:** one zone per grid (`resolveTimeZone`), passed to literal filters, formatting and edit text; the sources never see a zone. Instants compare to the microsecond; export writes UTC.
- **Calculated fields** never reach a source: `listReadFields` leaves them out, so no source selects, matches or sorts one.
- **Wire form:** one per value type, converted in core (`toWireRow`); ids are lowercase UUIDs.
- **Paging:** keyset after the last row's sort tuple, the key last.
- **Groups and totals:** one blank bucket (null or empty text); a total is the exact decimal sum.
- **Options:** ordered by label then value in code-point order, matched by `foldCase`; known values resolve in one lookup per field. `filter-grid-drizzle` compares a lookup's labels with `collate "pg_c_utf8"`, because a lookup label is built text with no column collation.
- **Export:** the Export button calls the grid's `export` with the visible columns and shows a refusal; it never downloads by itself. A client grid's memory source builds the whole filtered result in those columns and downloads it in the browser, refusing past `EXPORT_CEILING` with `export_too_large`. A server grid's export is the application's, since its scale (streaming, a queue, a cap) is the application's knowledge: it is given the query, the columns and the file name and makes the file itself, and `filter-grid-drizzle` supplies none. The CSV is UTF-8 with a BOM, CRLF, every text cell quoted, and a cell that starts like a formula led by an apostrophe; core's CSV encoding is there for an application's own file.
- **Limits:** core constants the grid and the memory source apply (`GROUP_LIMIT`, `OPTION_LIMIT`, `FILTER_MAX`, `DEFAULT_EDIT_LIMIT`, `MOVE_WRITES_MAX`). `EXPORT_CEILING` is the memory source's alone, which may lower it, never raise it. A server grid's other limits are the application's.
- **Write checks** are the application's: the memory source evaluates its own, and the demo's database functions `move_orders` and `edit_orders` run theirs; the conformance cases keep the two alike.
- **Moves** check their anchor and neighbour but write only rows that change, lock rows in key order, and are refused as `move_conflict` when stale.
- **Write permissions:** a lane step is allowed when the transitions `getLanes` answers hold it, any step when it answers none.
- The user's query is held to `def.filters` and `FILTER_MAX` before a scope joins it.

### Cross-cutting

- **Localisation.** Core emits codes and params, never sentences; `./messages` holds the ICU catalogue (`en.json`) and the formatters. `formatMessage` looks a key up in the application's maps, then English, then returns the key, and never throws. A money field's own `currency` wins over the provider's. A number in an `errors.*` message goes through `#`, `{n, number}` or a plural.
- **Right to left.** Logical properties, `insetInlineStart`, and every message, count and value inside `<bdi>`.
- **Theming.** The library reads the application's `--ui-*` tokens and defines none. The small-screen layout is opt-in (`container: fg-layout / inline-size`); the filter drawer fills the screen under 40rem.
- **React.** The package is compiled with the React Compiler and ships no `useMemo`. React unit tests render statically; what sits behind a popup, click, drag or focus is tested in a browser by the package's own Playwright suite (`browser/`), over the memory source, its components imported from `src/` and served by `Bun.serve` from an HTML import. `browser/` has its own `package.json` with `sideEffects: true`, because Bun drops an HTML entry's script when the enclosing package lists `sideEffects` as an array.

## Develop

```bash
bun install
bun run typecheck
bun run lint
bun run test
bun run dev
```

Each script runs through Turborepo, which builds the packages a task needs first, core then the others, and caches every task. The demo serves on port 3040 and needs `apps/demo/.env.local`.

## Releasing

`bun run release <version>` (`scripts/release.ts`) releases the three packages. It refuses a dirty tree, a branch other than `main`, a version that is not plain `x.y.z` or one already tagged; runs `typecheck`, `lint` and `test`; sets the version in every package and core's exact pin in `-react` and `-drizzle`; and publishes with `npm publish --access public` in dependency order: core, then the others. A real run then commits `Release <version>` and tags `v<version>` (push them yourself); `--dry-run` runs every step except the upload and puts the bumped files back. If a step fails after the bump, it names what was published and what was not.

1. Run the slower checks: `bun run --filter demo test:db`, `bun run build` and `bun run --filter demo e2e`.
2. Log in with `npm login`, and check `npm whoami` and that the `@kikstart` scope belongs to that account.
3. Run `bun run release --dry-run <version>` and read each package's file list.
4. Run `bun run release <version>`.

## Licence

MIT. See [LICENSE](LICENSE).
