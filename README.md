# filter-grid

A composable data grid with filters, in three view types (table, list and board), built on [UI SDK](https://ui-sdk.dev). The library does not own your data: a client grid is given rows and does everything in memory; a server grid is given your functions and calls them.

Live demo: https://query-grid.vercel.app

The demo's [`/features`](https://query-grid.vercel.app/features) route walks through the grid features (several sort columns, export, selection, row open and actions, reorder and cells) over one client grid, with a note on how to try each.

## Principles

1. **Composition from the ground up.** Instead of a data grid library beside a list library, the table, list and board are three compositions of the same parts, and filtering, search, sorting, grouping, selection and the row panel compose into each of them. UI SDK makes this possible: every view type is composed from its behaviours (virtualisation, focus, selection, drag), not built as a monolith.
2. **Agent-friendly by design.** Field, filter and sort defs are plain data; a refusal from the application reaches the user as a code with a message.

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
- **Header components.** TODO
- **Context menu.** A row's actions open from a right click or the menu key.
- **Custom renderers.** A cell, a card or the row panel's body can be the application's own component.

## Packages

Three packages, released together at one version, so an application installs only what it runs:

- **`@kikstart/filter-grid`**, the framework-free core: the def and query types, the stores, URL sync and the messages. Use it alone under another framework.
- **`@kikstart/filter-grid-react`**, the React provider, hooks and components.
- **`@kikstart/filter-grid-drizzle`**, Drizzle builders for a server grid's own queries (`/pg`).

Core also has `/memory`, `/edit`, `/ui` and `/messages`; the React package has `/ui`, `/edit` and `styles.css`.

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

A def is plain data in a `.ts` file, so the server can import it too:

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

Give the provider rows, an array or a promise of one, and it filters, sorts, searches, groups, counts and totals them in the browser. It suits lists held in full, up to a few thousand rows.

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

Give the provider your functions instead. `getRows` is required: it answers rows, or a group level when the query groups, with the count and totals when it says `includeCount` or `includeTotals`. `getLanes`, `getOptions`, `getRow`, `export` and the writes each light up their feature only when supplied. Here `getRows` calls a GET route with the query as one JSON search param:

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

## Concepts

**The def.** One plain-data def per grid, a `BaseGridDef` constant ending in `_GRID_DEF`: its fields and their types, the row key, the default sort, and the grid-wide choices. Its `filters`, `sorts` and `groups` are the one place a field becomes filterable, sortable or groupable, in the order the controls show them; a field's type decides which operators its filter offers. Sources refuse a def they cannot serve when they are made.

**The provider.** `FilterGridProvider` holds one grid: it builds the query store and the stores that follow it, and gives them to every component below. It takes the def, then either `rows` (a client grid) or `server` (a server grid's functions), plus presentation and browser bounds with defaults. Two grids on one page are two providers.

**The components.** `@kikstart/filter-grid-react/ui` holds the grid's parts: the table, list and board view types, the filter bar, pills and sidebar, the count, totals, export and saved views. Each reads its grid from the provider, so you place only the ones you want, where you want them. For a UI of your own, use the hooks with core's stores and `./ui` behaviours.

**Sources.** A source is `GridFunctions`. The memory source (`/memory`) is what the provider runs over `rows`. A server grid's functions are the application's own, calling whatever backend it has: each is given the grid's request and answers rows and an opaque next cursor, a group level, the count and totals it was asked for, every lane's first page, or a problem. A move reaches `moveRow` as its intent, the row, its new lane and the rows it lands between, with the ranks core planned, which the application stores or ignores. The library ships no data access; `@kikstart/filter-grid-drizzle` builds a request's filters, search, sort and cursor as Drizzle conditions for the application's own queries, and the demo's GET routes (`apps/demo/src/app/api/orders`) show one way to serve them. The memory source and the Drizzle builders are held to the same answers by conformance; an application's own queries outside the builders may drift.

**Refusals.** Any function may refuse by throwing a `SourceError(code, params)` or returning `{ code, params }`. The user sees the `errors.<code>` message where the result would have been, after the request; nothing is disabled in advance. Every sentence comes from core's `./messages` catalogue (English built in) or the provider's `messages`, which may override any key and add the application's own codes; `locale` and `currency` format every number, sum and date.

**Grid state.** The provider holds one `GridState`, `{ query, layout }`: the query is the filters, search, sort, grouping, view type (table, list or board), Edit mode and the open row; the layout is the columns, the sidebar's open state and the row panel's width. `useGridState()` reads, sets and watches it. `initialState` seeds it, so the server and the hydrating client render the same grid, and `initialPage` gives the first page. Two adapters decide where it lives.

**The URL.** The `url` adapter holds the query. By default it is the address bar, read and written on the History and Navigation APIs with no router dependency: a deliberate change is a history entry, so Back undoes it, and a link shares the grid as it is. On the server, turn the request's query string into the first state with core's `readGridQuery`. Change the query only through the grid's actions, never by writing its URL keys. A grid that must not touch the address bar passes its own `GridUrl`:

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

**Storage.** The `storage` adapter holds the layout and the saved views, never the query: `load()` returns them (or a promise of them) once, and `save()` is called on each change.

**Browser storage (the default):** each grid includes a small script in the page's HTML, which the browser runs before anything appears on screen.

- It turns the saved layout into CSS custom properties: column widths, order, visibility and pinning, the sidebar's state and the panel width.
- It reads the view from the address bar, showing a placeholder instead of the wrong view and hiding Sort on a fixed-order board.
- The grid's styles read those properties, so the page first appears in the visitor's layout and nothing moves.

**Server storage:** the application reads the saved layout on the server and passes it to the grid, so the page's HTML already has it. The cost is that the page isn't static.

## Develop

```bash
bun install
bun run typecheck
bun run lint
bun run test
bun run dev
```

Each script runs through Turborepo, which builds the packages a task needs first, core then the others, and caches every task. The demo serves on port 3040 and needs `apps/demo/.env.local` (see `apps/demo/.env.example`). Its database scripts and browser suites are in `AGENTS.md` and `apps/demo/AGENTS.md`.

## Releasing

The three packages are released together at one version by `bun run release <version>` (`scripts/release.ts`). It refuses a dirty tree, a branch other than `main`, a version that is not plain `x.y.z` or one already tagged; runs `typecheck`, `lint` and `test`; sets the version in every package and core's exact pin in `-react` and `-drizzle`; and publishes with `npm publish --access public` in dependency order: core, then the others. A real run then commits `Release <version>` and tags `v<version>` (push them yourself); `--dry-run` runs every step except the upload and puts the bumped files back. If a step fails after the bump, it names what was published and what was not.

1. Run the slower checks: `bun run --filter demo test:db`, `bun run build` and `bun run --filter demo e2e`.
2. Log in with `npm login`, and check `npm whoami` and that the `@kikstart` scope belongs to that account.
3. Run `bun run release --dry-run <version>` and read each package's file list.
4. Run `bun run release <version>`.

## Licence

MIT. See [LICENSE](LICENSE).
