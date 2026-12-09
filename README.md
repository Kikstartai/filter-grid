# filter-grid

A composable data grid with filters, in three layouts (table, list and board), built on [UI SDK](https://ui-sdk.dev). The library does not own your data: a client grid is given rows and does everything in memory; a server grid is given your functions and calls them.

Live demo: https://query-grid.vercel.app

The demo's [`/features`](https://query-grid.vercel.app/features) route walks through the grid features (several sort columns, export, selection, row open and actions, reorder and cells) over one client grid, with a note on how to try each.

## Principles

1. **Composition from the ground up.** Instead of a data grid library beside a list library, the table, list and board are three compositions of the same parts, and filtering, search, sorting, grouping, selection and the row panel compose into each of them. UI SDK makes this possible: every layout is composed from its behaviours (virtualisation, focus, selection, drag), not built as a monolith.
2. **Agent-friendly by design.** Field, filter and sort defs are plain data; a refusal from the application reaches the user as a code with a message.

## Features

What filter-grid does for a user, one sentence per feature, in the order AG Grid's documentation lists its features.

**Data and columns**

- **Row data: client and server.** A client grid is handed its rows and does everything in the browser; a server grid calls the application's functions a page at a time, offers a feature only when its function is supplied, and shows a refusal as a message where the result would have been.
- **Column definitions.** One plain-data def per grid names the fields and their types (text, choices, numbers, money, dates, lists), the row key, and which fields filter, sort, group, total and search.
- **Column sizing, moving and pinning.** Users resize, reorder, hide and pin columns with the mouse or the keyboard, pinned columns stay in view as the grid scrolls sideways, and the arrangement is remembered per grid and shown from the first paint, with no flash after a reload.
- **Column menu.** Each column header has a menu to sort, filter, group by, pin or hide its column, and the Columns menu shows, hides and pins every column in one place.

**Sorting, filtering and search**

- **Row sorting.** Click a header or use the Sort button to sort by up to three columns, and Default sort returns to the def's order.
- **Filtering.** Each field filters with the operators that fit its type (contains, between, any of, blank, date periods such as Last 7 days), several filters combine with Match all or Match any, and the application can add a hidden scope, such as a folder or the Bin, to every read.
- **Filter UI.** Filters show as a pill bar above the grid or a sidebar beside it (a drawer on phones), with a control fitted to each type, "+ Add filter" for the extra ones, checklists for choices, date periods of your own, and lookups that load their options as you type.
- **Quick filter (search).** One search box finds the rows whose chosen fields match every word typed, together with any filter and sort.

**Grouping and layouts**

- **Row grouping and aggregation.** Group the table by up to three fields, each group row showing its count and sums, with a totals row of live sums at the foot of the grid.
- **Layouts (table, list, board).** The same query shows as a table, a list of cards that fits its width, or a board with a lane per value, picked from one switch and kept in the URL.

**Rows**

- **Row dragging.** Drag a row or card, or move it by keyboard, to keep your own order or to move a card to a lane the application allows, and a refused move goes back with its reason.
- **Row selection.** Select rows or cards with checkboxes and Shift, or everything matching the query, and act on them with the application's bulk actions in the selection bar.
- **Row actions and context menu.** A row opens through a link or the application's callback, and its actions menu opens from its button, a right click or the menu key.
- **Row panel.** Opening a row shows its fields in a panel beside the grid that follows the arrow keys in the table, steps with Previous and Next, expands or resizes, keeps the row in the URL, and covers the grid on a phone. Placed as `EditableRowPanel`, its Edit button edits that one row in any layout, saved in one request.

**Cells**

- **Cell editing.** Edit mode lets users change text cells like a spreadsheet, holding drafts in the browser until one Save writes them all, with undo, a check on each value and a warning when someone else changed the cell.
- **Cell rendering and tooltips.** Values are formatted by type in the user's locale, choices can show as coloured badges, the application can draw any field its own way, and a cut-off cell shows its whole value in a tooltip.

**Output, state and access**

- **Status bar.** The table, list and paged list report a load error and the next page loading, and nothing else; the count of matching rows sits wherever the application places it.
- **CSV export.** Export downloads the whole filtered, sorted result in the visible columns as a spreadsheet-safe CSV file, not just the rows loaded.
- **Grid state and saved views.** Filters, search, sort, grouping, layout and the open row live in the URL, so a link shares the grid as it is and Back undoes the last change, and users can save, rename and reapply named views. A grid def can also list preset views (`views`: a label with filters, sort and search) as plain data, shown read-only above the user's own.
- **Keyboard navigation and accessibility.** Every cell, menu, move and resize works from the keyboard, a range of cells copies as tab-separated text, and controls are labelled for screen readers, an unavailable one saying why.
- **Localisation and RTL.** Every sentence comes from one replaceable message catalogue with English built in, numbers, money and dates follow the application's locale and currency, and the grid mirrors on a right-to-left page.
- **Theming.** The grid takes its look from UI SDK's design tokens, so dark mode and a restyle come from repointing them, with stable `qg-` classes for anything more.

**Planned**

- **Live updates**, deferred: an optional change feed, by polling or server-sent events, that patches the loaded rows and refreshes the counts.
- **The other editors**: number, money, Yes/No, options, lookup, date and long text, with copy, cut, paste and range edits (see Editing in `docs/DESIGN.md`).

**Not planned**

- **Pinned rows**: the table's fixed totals row and the group rows already give the summary rows they are used for.
- **Pivoting and tree data**: neither fits a grid whose job is finding rows.
- **Excel export**: the CSV opens in every spreadsheet.
- **Master/detail**: the row panel shows a row's details beside the grid.
- **Pagination controls**: the grid scrolls endlessly, loading the next page as you go.

## Packages

Four packages, released together at one version, so an application installs only what it runs:

- **`@kikstart/filter-grid`**, the framework-free core: the def and query types, the stores, URL sync and the messages. Use it alone under another framework.
- **`@kikstart/filter-grid-react`**, the React provider, hooks and components.
- **`@kikstart/filter-grid-sql`**, ready-made grid functions as parameterised SQL, run by the application's own executor.
- **`@kikstart/filter-grid-postgrest`**, ready-made grid functions over PostgREST, through any client of the right shape.

Core also has `/memory`, `/edit`, `/ui`, `/messages` and `/conformance`; the React package has `/ui`, `/edit` and `styles.css`.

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

Give the provider your functions instead. `rows` is required; every other function lights up its feature only when supplied. Here each one calls a GET route with the query in the page URL's own format:

```tsx
"use client";

import {
  encodeQuery,
  type GridFunctions,
  type QueryState,
} from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { DataGrid, FilterBar } from "@kikstart/filter-grid-react/ui";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

async function getJson(path: string, query: QueryState, signal: AbortSignal) {
  const params = encodeQuery(ORDERS_GRID_DEF, query);
  const response = await fetch(`${path}?${params}`, { signal });
  return response.json();
}

const ORDERS_FUNCTIONS: GridFunctions = {
  rows: (query, signal) => getJson("/api/orders/rows", query, signal),
  count: (query, signal) => getJson("/api/orders/count", query, signal),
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

Each route decodes the query with `decodeQuery`, holds it to the def with `validateUserQuery`, and answers from a source such as `createSqlSource`: a page and the cursor of the next, or a problem `{ code, params }`. The demo's `/storefront` (`apps/demo/src/core/storefront`) is the worked example. Keep the functions object a module constant: functions cannot cross from a server component to a client one.

### Row links

Give a layout `rowHref` and each row opens its own page. Pass the router's link component once, on the provider, so the click changes page inside the application; without `link` the row is a plain link. Turn off its viewport prefetch, or every row on screen sends a request.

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

**The components.** `@kikstart/filter-grid-react/ui` holds the grid's parts: the table, list and board layouts, the filter bar, pills and sidebar, the count, totals, export and saved views. Each reads its grid from the provider, so you place only the ones you want, where you want them. For a UI of your own, use the hooks with core's stores and `./ui` behaviours.

**Sources.** A source is `GridFunctions`. The memory source (`/memory`) is what the provider runs over `rows`. `createSqlSource` writes parameterised SQL over one view for your executor to run, on the server. `createPostgrestSource` reads the same view through PostgREST, from the browser or the server. Or write your own, calling whatever backend you have. Every source gives the same answer, held by core's conformance cases.

**Refusals.** Any function may refuse by throwing a `SourceError(code, params)` or returning `{ code, params }`. The user sees the `errors.<code>` message where the result would have been, after the request; nothing is disabled in advance. Every sentence comes from core's `./messages` catalogue (English built in) or the provider's `messages`, which may override any key and add the application's own codes; `locale` and `currency` format every number, sum and date.

**The URL.** Filters, search, sort, grouping, layout, Edit mode and the open row live in the URL, which the provider reads and writes itself, with no router dependency. A deliberate change is a history entry, so Back undoes it; a link shares the grid as it is. Pass the request's query string as `queryString` (and the first page as `initialPage`) and the server renders the same grid. Change the query only through the grid's actions, never by writing its URL keys.

## Develop

```bash
bun install
bun run typecheck
bun run lint
bun run test
bun run dev
```

Each script runs through Turborepo, which builds the packages a task needs first, core then the others, and caches every task. The demo serves on port 3040 and needs `apps/demo/.env.local` (see `apps/demo/.env.example`). Its database scripts, browser suites and the Neon Data API settings it relies on are in `AGENTS.md` and `apps/demo/AGENTS.md`.

## Releasing

The four packages are released together at one version by `bun run release <version>` (`scripts/release.ts`). It refuses a dirty tree, a branch other than `main`, a version that is not plain `x.y.z` or one already tagged; runs `typecheck`, `lint` and `test`; sets the version in all four packages and core's exact pin in the other three; and publishes with `npm publish --access public` in dependency order: core, then `-react`, `-sql` and `-postgrest`. A real run then commits `Release <version>` and tags `v<version>` (push them yourself); `--dry-run` runs every step except the upload and puts the bumped files back. If a step fails after the bump, it names what was published and what was not.

1. Run the slower checks: `bun run --filter demo test:db`, `bun run build` and `bun run --filter demo e2e`.
2. Log in with `npm login`, and check `npm whoami` and that the `@kikstart` scope belongs to that account.
3. Run `bun run release --dry-run <version>` and read each package's file list.
4. Run `bun run release <version>`.

## Licence

MIT. See [LICENSE](LICENSE).
