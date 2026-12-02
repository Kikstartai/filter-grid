# @kikstart/filter-grid-react

React components for [filter-grid](https://github.com/Kikstartai/query-grid), built on [UI SDK](https://ui-sdk.dev): a composable filter and data grid for Postgres tables of any size, where the declared indexes decide what each grid filters and sorts, and an unavailable control says why.

```bash
npm install @kikstart/filter-grid @kikstart/filter-grid-react @ui-sdk/core@beta @ui-sdk/react@beta nuqs
```

React 19, UI SDK `0.1.0-beta.1` or later and nuqs 2.10 or later are peer dependencies. The provider keeps the query in the URL through nuqs, so mount a nuqs adapter above it (`nuqs/adapters/next/app`, `nuqs/adapters/react`, or your router's); the base components need none. Import UI SDK's stylesheet first, then this package's:

```ts
import "@ui-sdk/core/web.css";
import "@kikstart/filter-grid-react/styles.css";
```

| Entry point                              | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kikstart/filter-grid-react/components` | Controlled base components: `DataGrid` (and its parts), `FilterBar`, `SortControl`, `SearchFilter`, `FieldFilter`, `EqualsSelect`, `LookupFilter`, `CombineToggle`, `GroupControl`, `FilterChips`, `FilterSidebar`, `FacetPanel`, `CardList`, `StatusBoard`, `LayoutSwitch`, `ColumnsMenu`, `CountDisplay`, `TotalFooter`. Props in, callbacks out; no provider and no query. Also `FilterGridMessagesProvider` (`messages`, `locale`, `currency`), `useMessages`, `useLocale`, `useCurrency`, the column-state API, and `FieldDef` and `GridDef`, which add `cell` to core's `BaseFieldDef` |
| `@kikstart/filter-grid-react`            | `FilterGridProvider`, `StaticFilterGridProvider`, the read hooks, `useCapabilities`, `useAvailabilityState` and `useFilterGridActions`                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `@kikstart/filter-grid-react/ui`         | One bound wrapper per base component, under the same name. It reads the provider and renders the base component. The bound `FacetPanel` takes `field`, a field with `options` (`FacetPanelProps`), and `StatusBoard` reads the def's `laneField`                                                                                                                                                                                                                                                                                                                                             |
| `@kikstart/filter-grid-react/edit`       | `EditableDataGrid` and `EditButton`: Edit mode, with drafts, Save and Cancel. The editor loads when Edit mode first turns on                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `@kikstart/filter-grid-react/styles.css` | The stylesheet for the package's own elements, on UI SDK's `--ui-*` tokens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

A base component alone:

```tsx
import { DataGrid } from "@kikstart/filter-grid-react/components";

<DataGrid
  fields={fields}
  rows={rows}
  hasNext={hasNext}
  onEndReached={loadMore}
  loading={loading}
/>;
```

The bound grid, over a server that runs [`@kikstart/filter-grid-postgres`](https://www.npmjs.com/package/@kikstart/filter-grid-postgres):

```tsx
import { createHttpSource } from "@kikstart/filter-grid/http";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { DataGrid, FilterBar } from "@kikstart/filter-grid-react/ui";

const source = createHttpSource(ORDERS_GRID_DEF, "/api/orders");

<FilterGridProvider def={ORDERS_GRID_DEF} source={source}>
  <FilterBar />
  <DataGrid />
</FilterGridProvider>;
```

The provider always takes a `source`; the HTTP one builds its capabilities from the def, its indexes and `enforceIndexes`, so the controls allow exactly what the server accepts. It keeps the query in the URL through [nuqs](https://nuqs.dev), so mount its adapter for your framework; `StaticFilterGridProvider` takes a `queryString`, leaves the URL alone and needs no adapter. Two grids on one page each take a `urlPrefix`, which puts their keys under `a.f.status` and `b.f.status`.

The bound `FilterBar` and `FilterSidebar` take `fields`, the keys of the filters to show and their order; without it they show every field the grid can filter, and `children` replaces the lot. `DataGrid` is a compound on both sides: `<DataGrid />` is the default composition of `DataGrid.Root`, `.Toolbar`, `.Status`, `.ColumnsMenu` and `.Body`, and an application that wants a different toolbar composes the parts itself. `useFilterGridActions()` gives the changes the application's own control makes: `dispatch`, `loadMore`, `requestExact`, `setLayout`, `rememberLabel`, `loadOptions` and `moveRow`.

Every field gets one control: an operator select (equals, contains, greater or equal, on or before, in period, any of, none of, all of, blank and the rest, by the field's filter type) and a value editor picked by the operator. Beside them sit a Match all / Match any toggle and a Group control. On a server grid filters and sorts are offered only on indexed fields. While indexes are enforced (the default), an operator or sort no declared index answers, Match any, the search, grouping, Exact count, totals and facets are unavailable; with `enforceIndexes: false` an indexed field offers every operator of its filter type and they are all available. A client grid offers every operator and sort on every field. An unavailable control stays visible and keyboard-reachable, with its reason as its accessible description. A provider's `scope` ANDs filters the user never sees into every read. A grouped `DataGrid` mixes group headers and a load-more row per open group into the same virtual list; the base component takes them as `groups`.

The grid sorts by several columns (Shift+click a header adds one, and a sort the grid cannot use is disabled with its reason), selects rows for the application's bulk actions through `useRowSelection` and `DataGrid.Selection`, with everything matching as the query and never as ids, opens a row through `rowHref` or `onRowOpen`, shows a UI SDK Menu of `rowActions` per row, reorders a manually ordered list by drag or keyboard through `onRowReorder` (under another sort the handle switches to manual order), and numbers the rows in view with `rowNumbers`. `ExportButton` downloads the whole filtered result as CSV. Cells of your own go to the layout, not the def: `DataGrid`, `CardList` and `EditableDataGrid` take `cells`, a `GridCells` map of field key to `(value, row) => ReactNode`. A field with none renders a badge or a list from `render`, and `BadgeCell`, `ListCell`, `LinkCell` and `createLinkCell` are there for a cell of your own.

Every string comes from `FilterGridMessagesProvider`, with English built in, and the components follow the page's direction, right to left included.

The full documentation and the design are in the [repository README](https://github.com/Kikstartai/query-grid#readme). The three packages, `@kikstart/filter-grid`, `@kikstart/filter-grid-react` and `@kikstart/filter-grid-postgres`, are released together at the same version.

MIT licensed.
