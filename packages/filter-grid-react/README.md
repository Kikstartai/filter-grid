# @kikstart/filter-grid-react

React components for [filter-grid](https://github.com/Kikstartai/query-grid), built on [UI SDK](https://ui-sdk.dev): a data grid with filters in three layouts (table, list and board), composed around one query store. It does not own your data: give it rows, or your own functions.

```bash
npm install @kikstart/filter-grid @kikstart/filter-grid-react @ui-sdk/core@beta @ui-sdk/react@beta nuqs
```

React 19, UI SDK `0.1.0-beta.1` or later and nuqs 2.10 or later are peer dependencies. The provider keeps the query in the URL through nuqs, so mount a nuqs adapter above it (`nuqs/adapters/next/app`, `nuqs/adapters/react`, or your router's); the base components need none. Import UI SDK's stylesheet first, then this package's:

```ts
import "@ui-sdk/core/web.css";
import "@kikstart/filter-grid-react/styles.css";
```

| Entry point                              | Holds                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@kikstart/filter-grid-react/components` | Controlled base components: `DataGrid` and its parts, `FilterBar`, `FilterSidebar`, `FieldFilter`, `SortControl`, `SearchFilter`, `FilterChips`, `FacetPanel`, `CardList`, `StatusBoard`, `LayoutSwitch`, `ColumnsMenu`, `CountDisplay`, `TotalFooter`, and more. Props in, callbacks out. Also `FilterGridMessagesProvider`, `useMessages`, `useLocale`, `useCurrency` and the column-state API |
| `@kikstart/filter-grid-react`            | `FilterGridProvider`, `StaticFilterGridProvider`, the read hooks, `useFeatures` and `useFilterGridActions`                                                                                                                                                                                                                                                                                       |
| `@kikstart/filter-grid-react/ui`         | One bound wrapper per base component, under the same name, reading the provider                                                                                                                                                                                                                                                                                                                  |
| `@kikstart/filter-grid-react/edit`       | `EditableDataGrid` and `EditButton`                                                                                                                                                                                                                                                                                                                                                              |
| `@kikstart/filter-grid-react/styles.css` | Layout and look for the package's own elements, on UI SDK's `--ui-*` tokens                                                                                                                                                                                                                                                                                                                      |

A client grid takes rows:

```tsx
<FilterGridProvider
  def={TASKS_GRID_DEF}
  rows={rows}
  filters={TASK_FILTERS}
  sorts={TASK_SORTS}
>
  <FilterBar />
  <LayoutSwitch />
  <DataGrid />
</FilterGridProvider>
```

A server grid takes your functions; `rows` is required and each of `count`, `totals`, `facets`, `options`, `groups`, `export`, `saveEdits`, `changeLane`, `reorderRow` and `transitions` lights up its feature when you supply it:

```tsx
const ORDERS_FUNCTIONS: GridFunctions = {
  rows: (query, signal) => fetchOrders(query, signal),
  count: (query, signal) => countOrders(query, signal),
};

<FilterGridProvider
  def={ORDERS_GRID_DEF}
  server={ORDERS_FUNCTIONS}
  filters={ORDER_FILTERS}
>
  …
</FilterGridProvider>;
```

- A function may refuse by throwing or returning `{ code, params }`; the user reads the message for that code from `FilterGridMessagesProvider` after the request, and the rows already shown stay.
- The provider's `filters` and `sorts` defs decide what the filter bar, the sidebar, the phone drawer and the sort control show. A field's `sortable` and `filterable` decide its header menu.
- `LayoutSwitch` moves between `table`, `list` and `board` and writes `?layout=`.

The full documentation and the design are in the [repository README](https://github.com/Kikstartai/query-grid#readme).

## Licence

MIT.
