# @kikstart/filter-grid-react

React components for [filter-grid](https://github.com/Kikstartai/filter-grid), built on [UI SDK](https://ui-sdk.dev): a data grid with filters in three layouts (table, list and board), composed around one query store. It does not own your data: give it rows, or your own functions.

```bash
npm install @kikstart/filter-grid @kikstart/filter-grid-react @ui-sdk/core@beta @ui-sdk/react@beta
```

React 19 and UI SDK `0.1.0-beta.1` or later are peer dependencies. The provider holds the grid's state, keeps its query in the URL (by default the address bar, on the History and Navigation APIs) and its layout and saved views in storage (by default local storage), and renders on the server from an `initialState` and an `initialPage`. Place `FilterGridScript` once in the root layout so saved layouts paint before the first paint. Import UI SDK's stylesheet first, then this package's:

```ts
import "@ui-sdk/core/web.css";
import "@kikstart/filter-grid-react/styles.css";
```

| Entry point                              | Holds                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kikstart/filter-grid-react`            | `FilterGridProvider`, `FilterGridScript`, the read hooks, `useGridState`, `useFeatures`, `useFilterGridActions`, `FormatProvider`, `useFormat`, `useLocale` and `useCurrency`                                                                                                                                                                                                                                             |
| `@kikstart/filter-grid-react/ui`         | The components: `DataGrid` and its parts, `FilterBar`, `FilterSidebar`, `FilterSidebarToggle`, `FilterSidebarLayout`, `FieldFilter`, `SortMenu`, `GroupMenu`, `SearchFilter`, `FilterPills`, `CombineToggle`, `CardList`, `PagedList`, `StatusBoard`, `LayoutSwitch`, `ColumnsMenu`, `CountDisplay`, `TotalFooter`, `ExportButton`, `SavedViews` and the ready-made cells. Each reads its grid from the provider above it |
| `@kikstart/filter-grid-react/edit`       | `EditableDataGrid` and `EditButton`                                                                                                                                                                                                                                                                                                                                                                                       |
| `@kikstart/filter-grid-react/styles.css` | Layout and look for the package's own elements, on UI SDK's `--ui-*` tokens                                                                                                                                                                                                                                                                                                                                               |

A client grid takes rows:

```tsx
<FilterGridProvider def={TASKS_GRID_DEF} rows={rows}>
  <FilterBar />
  <LayoutSwitch
    layouts={[
      { layout: "table", label: "Table" },
      { layout: "list", label: "List" },
    ]}
  />
  <DataGrid />
</FilterGridProvider>
```

A server grid takes your functions; `rows` is required and each of `count`, `laneCounts`, `laneRows`, `totals`, `options`, `groups`, `export`, `saveEdits`, `changeLane`, `reorderRow` and `transitions` lights up its feature when you supply it:

```tsx
const ORDERS_FUNCTIONS: GridFunctions = {
  rows: (query, signal) => fetchOrders(query, signal),
  count: (query, signal) => countOrders(query, signal),
};

<FilterGridProvider def={ORDERS_GRID_DEF} server={ORDERS_FUNCTIONS}>
  …
</FilterGridProvider>;
```

`export` is yours on a server grid: it is given the query, the visible columns and the file name, and makes the file itself. The Export button shows only its refusal. A client grid downloads its CSV from memory.

- A function may refuse by throwing or returning `{ code, params }`; the user reads its `errors.<code>` message from core's `./messages`, or the provider's `messages`, after the request, and the rows already shown stay.
- The grid def's `filters` decides what the filter bar, the sidebar, the phone drawer and the header menus filter by; its `sorts` decides what the sort control and the header sort by. A sort that is not a visible column is a hidden field named in `sorts`.
- Every component reads the grid from its provider; two grids on one page are two providers. For a UI of your own, use core's stores and `./ui` behaviours with this package's hooks.
- `LayoutSwitch` moves between `table`, `list` and `board` and writes `?layout=`.

The usage is in the [repository README](https://github.com/Kikstartai/filter-grid#readme) and the design in [`docs/DESIGN.md`](https://github.com/Kikstartai/filter-grid/blob/main/docs/DESIGN.md).

## Licence

MIT.
