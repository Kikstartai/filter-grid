# filter-grid

A bun workspace of three published packages and one demo. The README holds the usage; `docs/DESIGN.md` holds the current design.

One framework-free core and one package per UI framework (`filter-grid-react`). A new framework is a new package, never code in core or in another package. A backend is the application's: the library ships no data access.

| Path                           | Package                         | Holds                                                                                                                                                                                                                                                                                                               |
| ------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/filter-grid`         | `@kikstart/filter-grid`         | the core: the query contract, `OPERATORS`, the stores, URL sync, column state, the memory source (`./memory`), the edit session (`./edit`), the UI SDK behaviour (`./ui`), the ICU messages (`./messages`). No React or `pg`                                                                                        |
| `packages/filter-grid-react`   | `@kikstart/filter-grid-react`   | provider, hooks and the formatter (`.`), the components, each reading its grid from the provider (`./ui`), Edit mode (`./edit`), `./styles.css`: components, hooks, the provider and adapters only                                                                                                                  |
| `packages/filter-grid-drizzle` | `@kikstart/filter-grid-drizzle` | the Drizzle reads (`./pg`): a request's filters, search, sort and keyset cursor as Drizzle conditions and order terms, `toPage`, and `drizzlePaginate`, `drizzleLanes`, `drizzleOptions` and `drizzleRow`, each a read on the database and table the application passes; never a connection, a write, auth or route |
| `apps/demo`                    | `demo`                          | the Next.js demo site: its defs, its GET read routes and write actions over `filter-grid-drizzle`, its migrations and the storefront                                                                                                                                                                                |

## Commands

Run from the repo root. Each script runs its task in every workspace through Turborepo (`turbo.json`, plus `apps/demo/turbo.json` and `packages/filter-grid/turbo.json`). A task first builds the packages it depends on, core before the others, because they and the demo consume their `dist`; the order comes from the workspace dependencies. Turbo caches each task in `.turbo`, so a package unchanged since its last build is not built again, and an unchanged task replays its result. A new environment variable a task reads goes in that task's `env`, or Turbo's strict mode hides it from the task.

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

The demo needs `apps/demo/.env.local` with `FILTER_GRID_DATABASE_URL` (see `apps/demo/.env.example`). `bun run --filter demo test:db` runs against that database. The demo's schema and indexes are plain SQL in `apps/demo/db/migrations`, applied by `db:setup` or `db:migrate`.

The library's own browser suite is Playwright in `packages/filter-grid-react/browser`, over a `Bun.serve` harness of the package's components on the memory source; it starts the harness on port 3070 (`BROWSER_PORT` picks another) unless a server already listens there.

```bash
bun run test:browser
```

The demo's browser suite is Playwright in `apps/demo/e2e`. It needs `bun run build` first and starts `next start` on port 3040 (`E2E_PORT` picks another) unless a server already listens there. Board moves write to the database, so they run after the read-only tests.

```bash
bun run --filter demo e2e
```

The three packages are released together by `release` (see the README's Releasing section): it refuses a dirty tree or a failing check, bumps all three to one version, builds core first and publishes each with `npm publish --access public` in dependency order. `--dry-run` runs everything except the upload. Only the user publishes.

```bash
bun run release --dry-run 0.5.0
```

## Checks

| Suite           | Command                         | Needed when                                                                                                                                                                                                                                                                                      | Rough time            |
| --------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- |
| unit            | `bun run test`                  | every change                                                                                                                                                                                                                                                                                     | 17 s                  |
| typecheck       | `bun run typecheck`             | every change                                                                                                                                                                                                                                                                                     | 14 s                  |
| lint            | `bun run lint`                  | every change                                                                                                                                                                                                                                                                                     | 5 s                   |
| build           | `bun run build`                 | every change: before e2e, and before a commit                                                                                                                                                                                                                                                    | 7 s with Next's cache |
| library browser | `bun run test:browser`          | a change to `packages/filter-grid-react` or core's `./ui`; needs no build of the package, which it imports from `src/`; serves the harness on 3070 (`BROWSER_PORT` picks another)                                                                                                                | 10 s                  |
| browser (e2e)   | `bun run --filter demo e2e`     | the specs for the journeys a change touches, always; the whole suite for a change to `packages/filter-grid-react`, core's `./ui` or shared demo UI in `apps/demo/src`; needs a build; board moves write to the database, which limits running it beside `test:db`; `E2E_PORT` when 3040 is taken | 7 min whole suite     |
| database        | `bun run --filter demo test:db` | a change to core's query or filter code or the memory source, or `filter-grid-drizzle`, or the demo's read routes, server functions, SQL, defs or `apps/demo/db`; needs `apps/demo/.env.local`                                                                                                   | 6 min                 |
| dev console     | `bun run --filter demo e2e:dev` | a change to a route, its segment config, Next.js, hydration or the layout script that runs before the first paint; starts `next dev` on 3041, and Next allows one per project, so `E2E_DEV_PORT` at yours when it runs                                                                           | 2 min                 |

Property tests (fast-check) run 100 cases by default; `FC_RUNS=10000` runs a deep pass. New ones follow the kikstart plugin's `property-tests` skill, with `packages/filter-grid/src/model/query-url.test.ts` as the worked example.

## UI SDK

Before using ui-sdk, follow the ui-sdk skill (`.agents/skills/ui-sdk`), and read `packages/filter-grid-react/node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `core.md` in the same folder by heading and read `rendering.md` next to it.

## Principles

1. Composition from the ground up. Instead of a data grid library beside a list library, the table, list and board are three compositions of the same parts, and filtering, search, sorting, grouping, selection and the row panel compose into each of them. UI SDK makes this possible: every view type is composed from its behaviours (virtualisation, focus, selection, drag), not built as a monolith.
2. Agent-friendly by design. Field, filter and sort defs are plain data; a refusal from the application reaches the user as a code with a message from core's `./messages`.

## Working rules

- Standard first: before building anything, name the documented standard approach for it (the framework's or vendor's own guidance, a standard library) and use it. A custom solution needs a written reason in this repo's docs.
- Name each read's transport: every read is a server render or a GET route, never a server action. A brief or design states the transport of every read.
- State the current design: `docs/DESIGN.md` says how things are now, as short rules, in the same change that alters them. Give a reason only where a later session would be tempted by the alternative. No decision history, dates or test evidence.
- Settle the design before building: one agreed design, with every open point tested, before code. Never work a design out by building it.
- Check claims against the code before agreeing: a summary from another session, a doc or a report is a lead, not a fact.
- Fixed request count: one user action makes a fixed, small number of requests, never one per row, group or item (the N+1 query problem). If a backend cannot answer in one request, change the design (load on demand, a database function); never loop.
- Preferences before paint: a per-visitor preference that changes how a page looks (layout, columns, a panel's open state or width, theme) lives in the browser. A small inline script applies it before the first paint over static HTML that carries the defaults, and hydration renders the defaults then switches before paint. Never read a preference from the request (a cookie or a header), even inside `<Suspense>`: it paints the right layout first only by rendering per request, so the page loses its static shell. Never apply it in an effect after paint: it flashes. This is the pattern in Next.js's "How to prevent flash before hydration" guide. A design states its cost to the static shell and to the first paint.

## Library rules

- An architecture review (greenfield) covers the library, `packages/`, only. The demo is an example application: its deployment, routes and migrations are reviewed as demo code, never counted as the library's architecture.
- The library has no domain names. The application passes its defs in; nothing in `packages/` imports one.
- The library owns no data access. A client grid is given `rows` (an array, or a promise of one) and the memory source, grid functions like any other, filters, sorts, searches, groups, counts and totals them in the browser. A server grid is given `GridFunctions`, five reads and the writes: `getRows` is required and answers rows, or a group level when the request's `group` is not empty, with the count and totals it includes (`includeCount`, `includeTotals`); `getLanes` answers every lane's count and first page in one request, with the transitions when asked; `getOptions`, `getRow`, `export`, `saveEdits` and `moveRow` each light up their feature only when supplied; `moveRow` is given the move's intent (the row, its new lane, the rows it lands between) with the ranks core planned, which the application may ignore; without one its control is absent. A server grid's functions are the application's: only `filter-grid-drizzle` builds SQL, as Drizzle conditions and order terms from a request, and runs a read only on the database the application hands it; nothing in `packages/` opens a connection, writes, holds a database error code, imports `pg`, holds auth or speaks to a server route of its own. The cursor a server grid's `getRows` answers is an opaque string the grid hands back unread; `filter-grid-drizzle`'s `toPage` builds one and its `buildCursor` reads it back.
- What a filter means is decided once, in core: `OPERATORS`, `FILTER_VALUE_TYPES` and the rules on blanks, case and time. The memory source carries them out over rows and `filter-grid-drizzle` as Drizzle conditions; the memory source and the Drizzle builders are held to the same answers by conformance; an application's own queries outside the builders may drift.
- Any grid function may refuse by throwing or returning a problem `{ code, params }`. The library shows the matching `errors.<code>` message from core's `./messages` after the request; it never disables a control in advance because a function might refuse. The application adds its own codes as `errors.<code>` keys in the provider's `messages`.
- What is too expensive is the application's to decide; the library keeps no index list and shows whatever refusal a function answers.
- Groups are counted, ordered and cut by the source: a `groups` answer keeps the groups core's `GROUP_KEEP_ORDER` picks (largest first, ties by value in the field's own sort order) up to `GROUP_LIMIT`, and `sortGroups` only orders the kept ones for display.
- Every filter is `{ field, op, … }`, and core's two flat tables say the rest: `FILTER_VALUE_TYPES` gives each op the shape of its value (`value`, `between`, `period`, `list`, `blank`), and `OPERATORS` gives each filter type its ops; a field's filter type (from its def) picks its row. A field def carries no operators.
- The grid def's `filters` (`(string | FilterDef)[]`: a field key, or `{ field, label?, control?, operator?, operators?, periods?, shown?, required?, initialValues?, min?, max?, step? }`) is the one place a field becomes filterable: it decides which filters the pill bar, the sidebar, its phone drawer, Add filter and the column header menus offer, in its order. A filter is hidden until added unless it says `shown: true`; `operators` narrows its field's operators to an ordered subset; a date filter's `periods` lists its built-in, relative and fixed periods, on the def's `yearStart`. The grid def's `sorts` (`string[]`, field keys) is the one place a field becomes sortable: it gives the Sort button's choices, in its order, and the header's sort; a sort that is not a visible column is a field with `hidden: true` named in `sorts`. The grid def's `groups` (`string[]`, field keys) is the one place a field becomes groupable: it gives the Group button's Group by and Then by choices, in its order; absent, nothing groups, and a key naming no field or a field `isGroupField` rejects is refused by `validateGridDef` (`invalid_group_field`). What the def offers is a `FilterDef` and a sort key; what the query holds is a `Filter` and a `Sort`. There is no `filterable`, `sortable` or `groupable` flag and the provider takes no filter, sort or group defs: filters, sort, search and grouping live in the one query store, driven by the one def.
- A view type is `table`, `list` or `board` (`ViewTypeSwitch`, `setViewType`, `?view-type=`). A view is a saved view or a def's preset view (`views`).
- A scope is a wrapper around a data source (`withScope`), never part of the query, the URL or the pills, and it withdraws Match any.
- Intent the browser alone understands (`in_period`) stays in the query and the URL and is turned into literal filters by `withLiteralFilters` before a grid function sees it.
- A grid's saved layout (column state, the sidebar's open state, the row panel's width) follows Preferences before paint: the grid renders its own inline script, which reads the default local storage and applies the layout and the address's `?view-type=` view type before the first paint, carrying the provider's `nonce` when one is given. An application's own storage is not covered: it passes `initialState.layout` from its server render. The provider's `storage` adapter (default local storage) holds the layout and the saved views, never the query.
- What the browser needs to bound itself (`pageSize`, `editLimit`, the `editable` fields) is a plain provider prop with a default. Every other limit is the application's, inside its functions.
- One def per grid. Core's `BaseGridDef` and `BaseFieldDef` are the def; it is plain data in a `.ts` file, and a cell renderer lives in a browser-only `GridCells` map passed as `cells` to the view type's component. A grid def constant ends in `_GRID_DEF`.
- There is one query contract, in core. The React package imports it and never copies it.
- Core decides every rule (order, blanks, case, time, paging, counts) and the memory source carries it out. `filter-grid-drizzle` gives the memory source's answer, held by the demo's conformance cases (memory in the unit tests, the Drizzle path in `test:db`); a difference is a bug. A server grid's `export` is the application's own, so only the memory source supplies one. See `docs/DESIGN.md`'s Sources section.
- Core imports no React and no `pg` (`purity.test.ts`).
- Core's `./ui` holds the behaviour built on `@ui-sdk/core` (an optional peer of core), and `./messages` the ICU catalogue and formatter.
- The query store is the one writer of the URL, and a navigation enters it as one guarded `replace`, never a `QueryAction`; the provider wires `createUrlSync` between it and the `url` adapter (a `GridUrl`, default core's `createBrowserUrl`), and nothing else does. The data stores follow the query store and call the application's functions.
- Every sentence a user reads comes from `./messages`' `en.json` or the application's `messages` prop, through `useFormat()`, and a sentence that carries a count agrees with it through an ICU plural.
- Each component under `packages/filter-grid-react/src/ui` exists once and reads its grid (the query, the rows, the data source, the URL state) from the FilterGrid provider above it through the provider's hooks; its props carry only presentation (labels, `cells`, layout options) and callbacks the application handles. No component takes the query, rows, a data source or the URL as a prop, and there is no grid-handle prop: two grids on one page are two providers. The headless route for a custom UI is core's stores, core's `./ui` behaviours and the React hooks. A context the package declares that carries none of the grid's state is allowed: `GridEditContext` (`ui/grid-edit.ts`, null outside Edit mode) is how the edit layer hands the grid its session, and `RowPanelEditContext` (`ui/row-panel-edit.ts`, null outside an `EditableRowPanel`) how it hands the row panel its editing; the filter sidebar's frame likewise hands its parts which filters show.
- A component owns its behaviour and its frame; what it draws for a row or inside a container is the application's, through a component prop (`card`, `body`) or children, with a def-built default when given none.
- The React package is built entirely on UI SDK components and behaviours. No hand-written primitives, no native `<select>` or date input, no Tailwind, no table library.
- Never read a mutable UI SDK object (`virtual.size()`, `virtual.items()`, `handle.state`) directly in render. Read it through `useSyncExternalStore` or a part's `state` / `children` function: the React Compiler caches the read on the stable object.
- Grid cells render as plain elements under a row part, never one `usePart` per cell.
- UI SDK components take their look from `@ui-sdk/core/web.css` and its `--ui-*` tokens; the app imports it once, before the package's CSS. `packages/filter-grid-react/src/styles.css` styles only the package's own elements (`fg-` classes), reads the same `--ui-*` tokens, defines none of its own, keeps every selector inside `:where()` and uses logical properties only. Never restyle the look of a UI SDK component there, except where UI SDK has no variant for a look the design needs and `docs/DESIGN.md` records it (the filter pill's buttons, the group toggle, the row panel's icon buttons, the Views trigger and view buttons, which wrap a long name, and a filter's checklist and period list); that rule names the `fg-` class and takes every colour from the `--ui-*` tokens. Layout the grid cannot work without stays inline, on `insetInlineStart` and never `left`.
- A message, a count or a formatted value a component renders goes inside `<bdi>`, so it keeps its own order in a right-to-left page.
- Relative imports carry their `.ts` / `.tsx` extension; the build rewrites them.

## Demo

- The demo's data paths, roles and conformance runs are in `apps/demo/AGENTS.md`.
- Verify runtime changes with `/verify`, following `.agents/skills/verify/SKILL.md`.
- Never force a subtree dynamic to satisfy the framework (`connection()`, `noStore`, `force-dynamic`, an `AtRequest`-style wrapper). A page renders static unless it reads real request data, and if a build complains, fix the cause, not the symptom.

## House style

- Brace every control-flow body (`if`, `else`, `for`, `while`), even single statements.
- An object shape is an `interface`; `type` only for unions, intersections, mapped, conditional, tuple or function types.
- A field's `type` is the data type the application declares; its `FilterType` is how the library filters it. A key holding either outside a field or filter def says `fieldType` or `filterType`; a bare `type` anywhere else is the object's own tag. Never `kind`.
- No nested conditionals in JSX, and no local `render*` closures or JSX parked in variables. Render states are early returns from a component, one condition per guard; a section with its own states is its own component.
- Zero comments by default. Only a single-sentence comment where the why is a non-obvious trap. No JSDoc restating signatures.
- The React Compiler is on: no `useMemo`, `useCallback` or `React.memo`.
- Read-function naming: `list*` returns a collection, never null; `get*` returns one item or null. `resolve*` picks one answer from several by a fixed order; `normalize*` guards and shapes one input. A function that finds the problems in an input is `validate*`, whatever it returns; a yes-or-no question about validity is `isValid*`. Never `check*`.
- A grid feature has one name, its `GridFunctions` key, on every layer that only carries it (`GridFeature`, `DataSource`, a wrapper): `source.getLanes`, `source.getRow`, `source.export`; the key wins over the `get*` / `list*` rule. A `DataSource` member that is a part of `getRows` follows that rule: `listRows` (a page), `listGroups` (a group level), `getSummary` (the count and totals). A React action takes a name of its own only when it does more than pass the call on (`loadMore`, `moveRow`), reshapes its arguments (`loadOptions`) or would be destructured under a reserved word (`exportRows`).
- Never call `.then` or `.catch` on a promise during render. The one exception is a page mapping its `params` promise to a feature component (`params.then(({ part }) => …)`), so the feature takes an id and not a route prop.

## Commits

Single-line subjects, one coherent milestone per commit, explicit file paths. Format only the files you touched, with `bun x prettier --write <paths>`; prettier is pinned in the root `package.json`.
