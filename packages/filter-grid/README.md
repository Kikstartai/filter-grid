# @kikstart/filter-grid

The core of [filter-grid](https://github.com/Kikstartai/filter-grid): the query contract, the URL codec, validation, actions, and the stores behind a composed data grid with filters. Its one dependency is `intl-messageformat`, with `@ui-sdk/core` an optional peer for `./ui`. It is free of frameworks, not of the browser: it imports no React or database driver, but the address bar, local storage, download and Edit mode code use `window` and `document`. It owns no data access: the application gives it rows, or its own functions.

```bash
npm install @kikstart/filter-grid
```

| Entry point                      | Holds                                                                                                                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kikstart/filter-grid`          | Field and query types, `OPERATORS`, filter and sort defs, the URL codec, validation, actions and availability, the stores, chips, formatting, problems, `GridFunctions` and `createGridSource` |
| `@kikstart/filter-grid/memory`   | `createMemorySource`, grid functions answering the whole contract from an array or a promise of one                                                                                            |
| `@kikstart/filter-grid/edit`     | `validateCellValue`, `parseCellText`, `formatCellText`, `createDraftStore` and the edit session                                                                                                |
| `@kikstart/filter-grid/ui`       | the grid, board, row-picker, row-rail and editor behaviour built on `@ui-sdk/core`                                                                                                             |
| `@kikstart/filter-grid/messages` | the English ICU catalogue (`en.json`, also at `./messages/en.json`), `formatMessage`, `formatProblem`, `formatChip`, `formatReason` and the message types                                      |

```ts
import {
  createGridSource,
  defaultQuery,
  type GridFunctions,
} from "@kikstart/filter-grid";

const functions: GridFunctions = {
  getRows: async (query, signal) => listOrders(query, signal),
};

const source = createGridSource(ORDERS_GRID_DEF, functions);
const page = await source.listRows(
  defaultQuery(ORDERS_GRID_DEF),
  50,
  new AbortController().signal,
);
```

Usage is in the [repository README](https://github.com/Kikstartai/filter-grid#readme), the rules it follows in [ARCHITECTURE.md](https://github.com/Kikstartai/filter-grid/blob/main/docs/ARCHITECTURE.md), and what your application must secure in [SECURITY.md](https://github.com/Kikstartai/filter-grid/blob/main/docs/SECURITY.md). The three packages are released together at the same version.

MIT licensed.
