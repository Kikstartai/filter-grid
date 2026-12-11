# @kikstart/filter-grid

The core of [filter-grid](https://github.com/Kikstartai/filter-grid): the query contract, the URL codec, validation, actions, and the stores behind a composed data grid with filters. Its one dependency is `intl-messageformat`, with `@ui-sdk/core` an optional peer for `./ui`. It is free of frameworks, not of the browser: it imports no React or database driver, and only `createBrowserUrl` and `saveTextFile` touch `window` and `document`. It owns no data access: the application gives it rows, or its own functions.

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
  getRows: async (request, signal) => listOrders(request, signal),
};

const source = createGridSource(ORDERS_GRID_DEF, functions);
const page = await source.listRows(
  defaultQuery(ORDERS_GRID_DEF),
  50,
  new AbortController().signal,
);
```

- **Two operator tables.** A filter is `{ field, op, … }` in `QueryState.filters`; `FILTER_VALUE_TYPES` gives each op the shape of its value (`value`, `between`, `period`, `list`, `blank`), and `OPERATORS` gives each filter type its ops. A field's filter type (`text`, `number`, `date`, `choice`, `array`) follows from its def and picks its operators.
- **One meaning.** A filter means the same in every source: the memory source tests rows directly, and `@kikstart/filter-grid-drizzle` builds the same filter as a Drizzle condition. The memory source and the Drizzle builders are held to the same answers by conformance; an application's own queries outside the builders may drift.
- **Grid functions.** `getRows` is required and answers rows or a group level, with the count and totals it includes (`includeCount`, `includeTotals`); `getLanes`, `getOptions`, `getRow`, `export`, `saveEdits` and `moveRow` are optional, and `source.features` says which were supplied. `export` is given the query, the columns and a file name, and makes the file itself; the memory source's export builds the CSV and downloads it, and the CSV encoders are there for an application's own. `moveRow` is given a `MoveIntent`: the row, its new lane on a lane change, the rows it lands after and before, and the ranks core planned, which an application with its own ordering may ignore. Each may refuse by throwing or returning `{ code, params }`, which reaches the caller as a `SourceError`.
- **Capabilities.** `listGridCapabilities(def)` says what the def can express: every operator of the filter type of each field the def's `filters` offers, every field the def's `sorts` or `defaultSort` names as a sort, every field the def's `groups` names as a group. It decides what a URL may hold, never whether a query runs.
- **Availability.** `listAvailability(def, query, capabilities)` says which controls are available next, with a reason code for each unavailable one; `applyAction` applies an action only when the result is a query the def can express.
- **Intent.** `in_period` and `none_of` on fixed values stay in the query and the URL; `withLiteralFilters` turns them into `between` and `in` the rest before a function sees them.
- **The URL.** `f.<field>.<op>=<value>`, repeated per list value, `_empty` for blank in a list, `min..max` for a pair.
- **Scopes.** `withScope(source, scope)` ANDs fixed filters into every read and keeps them out of the query, the URL and the chips.
- **Stores.** `createGridStores` builds a grid's every store, its actions, its meta and its storage sync from the def and the grid functions. `createQueryStore` holds the query, the view type (`table`, `list`, `board`) and history; `createRowStore`, the count, total and label stores, `createGroupStore` and `createBoardStore` follow it and call the source. A refused first page keeps the rows already shown.
- **Codes, never sentences.** Problems and reasons are codes with params; the words are the UI's, in [`@kikstart/filter-grid-react`](https://www.npmjs.com/package/@kikstart/filter-grid-react).

The usage is in the [repository README](https://github.com/Kikstartai/filter-grid#readme) and the design in [`docs/DESIGN.md`](https://github.com/Kikstartai/filter-grid/blob/main/docs/DESIGN.md). The two packages are released together at the same version.

MIT licensed.
