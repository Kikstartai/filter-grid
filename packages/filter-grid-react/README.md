# @kikstart/filter-grid-react

React components for [filter-grid](https://github.com/Kikstartai/filter-grid), built on [UI SDK](https://ui-sdk.dev): a data grid with filters in four view types (table, list, cards and board), composed around one query store. It does not own your data: give it rows, or your own functions.

```bash
npm install @kikstart/filter-grid @kikstart/filter-grid-react @ui-sdk/core@beta @ui-sdk/react@beta
```

React 19 and UI SDK `0.1.0-beta.1` or later are peer dependencies. The provider holds the grid's state, keeps its query in the URL (by default the address bar, on the History and Navigation APIs) and its layout and saved views in storage (by default local storage), and renders on the server from an `initialState` and an `initialPage`. Import UI SDK's stylesheet first, then this package's:

```ts
import "@ui-sdk/core/web.css";
import "@kikstart/filter-grid-react/styles.css";
```

| Entry point                              | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kikstart/filter-grid-react`            | `FilterGridProvider`, the read hooks, `useGridState`, `useFeatures`, `useFilterGridActions`, `FormatProvider`, `useFormat`, `useLocale` and `useCurrency`                                                                                                                                                                                                                                                                                          |
| `@kikstart/filter-grid-react/ui`         | The components: `DataGrid` and its parts, `FilterBar`, `FilterSidebar`, `FilterSidebarToggle`, `FilterSidebarLayout`, `FieldFilter`, `SortMenu`, `GroupMenu`, `SearchFilter`, `FilterPills`, `CombineToggle`, `GridView`, `RowList`, `CardList`, `PagedList`, `StatusBoard`, `ViewTypeSwitch`, `ColumnsMenu`, `CountDisplay`, `TotalFooter`, `ExportButton`, `SavedViews` and the ready-made cells. Each reads its grid from the provider above it |
| `@kikstart/filter-grid-react/edit`       | `EditableDataGrid`, `EditableRowPanel` and `EditButton`                                                                                                                                                                                                                                                                                                                                                                                            |
| `@kikstart/filter-grid-react/styles.css` | Layout and look for the package's own elements, on UI SDK's `--ui-*` tokens                                                                                                                                                                                                                                                                                                                                                                        |

A client grid takes rows:

```tsx
<FilterGridProvider def={TASKS_GRID_DEF} rows={rows}>
  <FilterBar />
  <ViewTypeSwitch />
  <GridView />
</FilterGridProvider>
```

The def's `viewTypes`, such as `["table", "list", "cards"]`, says what the switch offers and `GridView` draws; pass `GridView` your own component for a view type to set it up: `<GridView list={TasksList} />`.

A server grid takes your functions; `getRows` is required, answering rows or a group level with the count and totals it is asked for, and each of `getLanes`, `getOptions`, `getRow`, `export`, `saveEdits` and `moveRow` lights up its feature when you supply it (`moveRow` is given the row, its new lane, the rows it lands between and the ranks core planned):

```tsx
const ORDERS_FUNCTIONS: GridFunctions = {
  getRows: (query, signal) => fetchOrders(query, signal),
};

<FilterGridProvider def={ORDERS_GRID_DEF} server={ORDERS_FUNCTIONS}>
  …
</FilterGridProvider>;
```

Usage is in the [repository README](https://github.com/Kikstartai/filter-grid#readme), the rules it follows in [ARCHITECTURE.md](https://github.com/Kikstartai/filter-grid/blob/main/docs/ARCHITECTURE.md), and what your application must secure in [SECURITY.md](https://github.com/Kikstartai/filter-grid/blob/main/docs/SECURITY.md).

## Licence

MIT.
