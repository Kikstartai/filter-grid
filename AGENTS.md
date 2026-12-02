# query-grid

A bun workspace of three published packages and one demo. The README holds the usage and the decisions; `docs/DESIGN.md` holds the current design.

| Path                           | Package                         | Holds                                                                                                                      |
| ------------------------------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `packages/query-grid`          | `@kikstart/query-grid`          | the core: the query contract, indexes and runnable queries, stores, the board, data sources. No React, DOM or `pg`         |
| `packages/query-grid-react`    | `@kikstart/query-grid-react`    | base components (`./components`), provider and hooks (`.`), bound wrappers (`./ui`), Edit mode (`./edit`), `./styles.css`  |
| `packages/query-grid-postgres` | `@kikstart/query-grid-postgres` | the server: def validation, SQL, `createGridHandler`, and `createPgExecutor` in `./pg`. No React; only `./pg` imports `pg` |
| `apps/demo`                    | `demo`                          | the Next.js demo site                                                                                                      |

## Commands

Run from the repo root. Each one builds the packages first, core then postgres then react, because the others consume their `dist`.

```bash
bun run typecheck
```

```bash
bun run lint
```

```bash
bun run test
```

```bash
bun run dev
```

The demo needs `apps/demo/.env.local` with `QUERY_GRID_DATABASE_URL`. `bun run --filter demo test:db` runs against that database. The demo's schema and indexes are plain SQL in `apps/demo/db/migrations`, applied by `db:setup` or `db:migrate`.

The browser suite is Playwright in `apps/demo/e2e`. It needs `bun run build` first and starts `next start` on port 3040 (`E2E_PORT` picks another) unless a server already listens there. Board moves write to the database, so they run after the read-only tests.

```bash
bun run --filter demo e2e
```

## Checks

| Suite         | Command                         | Needed when                                                                                                  | Rough time |
| ------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------- |
| unit          | `bun run test`                  | every change                                                                                                 | 1 min      |
| typecheck     | `bun run typecheck`             | every change                                                                                                 | 1 min      |
| lint          | `bun run lint`                  | every change                                                                                                 | 1 min      |
| database      | `bun run --filter demo test:db` | any change reaching SQL, defs or `apps/demo/db`; needs `apps/demo/.env.local`                                | 2 min      |
| build         | `bun run build`                 | before e2e and before a commit                                                                               | 2 min      |
| browser (e2e) | `bun run --filter demo e2e`     | any change the demo renders; needs a build; board moves write to the database; `E2E_PORT` when 3040 is taken | 5 min      |

## UI SDK

Before using ui-sdk, follow the ui-sdk skill if it's installed (`.agents/skills/ui-sdk`), and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading and read `rendering.md` next to it.

## Principles

1. Index-driven. A server grid always declares its indexes, and they are the one declaration of what it can filter and sort: the UI offers filters and sorts only on indexed fields. `enforceIndexes` on the def, default true: enforced, an operator or sort is available only when a declared index answers it, read from `OPERATORS`, and the server refuses the rest with a reason code; not enforced, an indexed field offers every operator of its filter type and Match any, the search, grouping and the summaries run live. A client grid declares no indexes and treats every field as indexed, as if enforcement were off. One derivation in core feeds the browser and the server for all three. The library never predicts speed.
2. Composition, not a monolith. Filtering and the grid are separate parts around one query state.
3. Agent-friendly by design: defs are plain data, the server checks every query against the def, and an unavailable control carries a reason code.

## Library rules

- The library has no domain names. The application passes its defs in; nothing in `packages/` imports one.
- Every filter is `{ field, op, … }` with `op` a key of the one `OPERATORS` table in core; a field's filter type (from its def) picks the operators it takes. On a server grid only an indexed field takes filters; while indexes are enforced, an operator is available only when a declared index of one of its `OPERATORS[op].indexTypes` types names the field, and when they are not, every operator of its filter type is. A field def carries no operators. Which filters show is a layout prop (`fields` on the bound `FilterBar` and `FilterSidebar`), never part of a def.
- While indexes are enforced the lookup is per field and operator, never per combination: a filter and a sort answered by different indexes are both available. Match any, the search, grouping, Exact count, totals and facets are unavailable, each with a reason code. `isQueryRunnable` and `validateQueryIndexes` in core are the one check; the server runs it before any SQL, and the control is unavailable with its reason, never hidden.
- An index is `{ filter, sort }`, `{ text }` or `{ array }`; each `OPERATORS` entry names the index types that answer it. A text or an array field may have an index of its own (`{ text: "name" }`, `{ array: "tags" }`). Indexes are always read, enforced or not; the library ships no schema tooling.
- A scope is a wrapper around a data source (`withScope`), never part of the query, the URL or the chips, and it withdraws Match any.
- Intent the browser alone understands (`none_of` on fixed values, `in_period`) stays in the query and the URL and is turned into literal filters at the data source by `withLiteralFilters`. The server never accepts it.
- Limits (`pageLimit`, `countCap`, `exportLimit`, `editLimit`) are set per grid on `PostgresGridDef`, each with a default, and served by `/limits` as `SourceLimits` (the limits plus the `editable` fields), which the browser reads through `useLimitsState()`. No package hard-codes a cap the def can override.
- One def per grid; each package reads its slice. The types are layers with unique names: core `BaseGridDef` and `BaseFieldDef`, postgres `PostgresGridDef` (plus `table` and the limits; `indexes` comes from core's `IndexedGridDef`). A def is plain data in a `.ts` file; React reads core's `BaseGridDef`, and a cell renderer lives in a browser-only `GridCells` map passed as `cells` to the bound layout. A grid def constant ends in `_GRID_DEF`.
- There is one query contract, in core. The other two packages import it and never copy it.
- Core imports no React, no DOM global and no `pg`. The postgres package imports no React, and its `.` entry imports no `pg`; only `./pg` does.
- Board moves are the application's: the handler's `moves` callbacks (`transitions`, `change`, `reorder`) write lanes and manual order, and the library writes no move SQL.
- Core and the postgres package emit codes and params, never English. Every sentence a user reads comes from `components/messages.tsx`, through `useMessages()`.
- A base component under `packages/query-grid-react/src/components` gets its data only through props and reports back through callbacks. It never reads the shared grid state (the query, the rows, the data source or the URL) from the QueryGrid provider; the bound wrapper of the same name under `src/ui` does that. A context the component declares and owns itself, carrying none of that state, is allowed: the grid's `GridEditContext` (`components/grid-edit.ts`, null outside Edit mode) is how the edit layer hands the grid its session.
- The React package is built entirely on UI SDK components and behaviours. No hand-written primitives, no native `<select>` or date input, no Tailwind, no table library.
- Never read a mutable UI SDK object (`virtual.size()`, `virtual.items()`, `handle.state`) directly in render. Read it through `useSyncExternalStore` or a part's `state` / `children` function: the React Compiler caches the read on the stable object.
- Grid cells render as plain elements under a row part, never one `usePart` per cell.
- UI SDK components take their look from `@ui-sdk/core/web.css` and its `--ui-*` tokens; the app imports it once, before the package's CSS. `packages/query-grid-react/src/styles.css` styles only the package's own elements (`qg-` classes), reads the same `--ui-*` tokens, defines none of its own, keeps every selector inside `:where()` and uses logical properties only. Never restyle the look of a UI SDK component there. Layout the grid cannot work without stays inline, on `insetInlineStart` and never `left`.
- A message, a count or a formatted value a component renders goes inside `<bdi>`, so it keeps its own order in a right-to-left page.
- Relative imports carry their `.ts` / `.tsx` extension; the build rewrites them.

## Demo

- Verify runtime changes with `/verify`, following `.agents/skills/verify/SKILL.md`.
- Never force a subtree dynamic to satisfy the framework (`connection()`, `noStore`, `force-dynamic`, an `AtRequest`-style wrapper). A page renders static unless it reads real request data, and if a build complains, fix the cause, not the symptom.

## House style

- Brace every control-flow body (`if`, `else`, `for`, `while`), even single statements.
- An object shape is an `interface`; `type` only for unions, intersections, mapped, conditional, tuple or function types.
- A field's `type` is the data type the application declares; its `FilterType` is how the library filters it. A key holding either outside a field def says `fieldType` or `filterType`; a bare `type` anywhere else is the object's own tag. Never `kind`.
- No nested conditionals in JSX, and no local `render*` closures or JSX parked in variables. Render states are early returns from a component, one condition per guard; a section with its own states is its own component.
- Zero comments by default. Only a single-sentence comment where the why is a non-obvious trap. No JSDoc restating signatures.
- The React Compiler is on: no `useMemo`, `useCallback` or `React.memo`.
- Read-function naming: `list*` returns a collection, never null; `get*` returns one item or null. `resolve*` picks one answer from several by a fixed order; `normalize*` guards and shapes one input. A function that finds the problems in an input is `validate*`, whatever it returns; a yes-or-no question about validity is `isValid*`. Never `check*`.
- Never call `.then` or `.catch` on a promise during render. The one exception is a page mapping its `params` promise to a feature component (`params.then(({ part }) => …)`), so the feature takes an id and not a route prop.

## Commits

Single-line subjects, one coherent milestone per commit, explicit file paths. Format only the files you touched, with `bun x prettier --write <paths>`; prettier is pinned in the root `package.json`.
