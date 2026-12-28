# filter-grid

A composable data grid with filters, in four view types (table, list, cards and board), built on [UI SDK](https://ui-sdk.dev). The library does not own your data: a client grid is given rows and does everything in memory; a server grid is given your functions and calls them.

Live demo: https://query-grid.vercel.app

The demo's [`/features`](https://query-grid.vercel.app/features) route walks through the grid features (several sort columns, export, selection, row open and actions, reorder and cells) over one client grid, with a note on how to try each.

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
- **Column sizing, moving and pinning.** Users resize, reorder, hide and pin columns. This is a per-visitor preference, kept in the browser and never in the URL.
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

- **View types (table, list, cards, board).** The same query shows as a table, one line per row, cards or a board; the def lists the ones a grid offers, and a selection stays through a switch.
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

Three packages, released together at one version, so an application installs only what it runs.

- **`@kikstart/filter-grid`**, the framework-free core: the def and query types, the stores, URL sync and the messages. It uses browser APIs, such as the address bar and local storage. Use it alone under another framework.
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

Give the provider your functions instead. Only `getRows` is required; each of the others lights up its feature when supplied (see [Data source](docs/ARCHITECTURE.md#data-source)). Here `getRows` calls a GET route with the query as one JSON search param:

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

- [docs/PRODUCT.md](docs/PRODUCT.md): who it is for, its principles and what it leaves out.
- [docs/DESIGN.md](docs/DESIGN.md): what a user sees and does.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it is built and why.
- [docs/SECURITY.md](docs/SECURITY.md): what the library guarantees and what your application must do. Read it before you put a server grid in front of private data.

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
