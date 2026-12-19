# filter-grid

A composable data grid: three published packages and a Next.js demo, in one bun and Turborepo workspace. `README.md` explains how to use the library, and its Design section states how it works now, as rules with their reasons. Read the Design rules for the part you are about to change, and update them in the same change when behaviour changes.

## Packages and their boundaries

- `packages/filter-grid` (core) decides every rule: what a filter means, order, blanks, paging, what can be edited or moved. It imports no React, `pg` or Drizzle, and `intl-messageformat` is its only runtime dependency. `@ui-sdk/core` is an optional peer that only `./ui` may reach.
- `packages/filter-grid-react` renders core's decisions with UI SDK components. It never restates a rule and never re-exports a core symbol.
- `packages/filter-grid-drizzle` turns a grid query into Drizzle conditions and reads, run on the database the application passes in.
- `apps/demo` is an example application. Read `apps/demo/AGENTS.md` before working there.

No package opens a connection, writes data, or holds auth, routes or database error codes. No package names the demo's domain (orders, customers). A server grid's data access belongs to the application, through `GridFunctions`.

## Commands

Run from the repo root. Turbo builds the packages a task depends on first.

| Command                         | Run it when                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `bun run typecheck`             | every change                                                                                            |
| `bun run lint`                  | every change                                                                                            |
| `bun run test`                  | every change; needs no database                                                                         |
| `bun run test:browser`          | the React package or core's `./ui` changed: popups, clicks, drags and focus are tested only in browsers |
| `bun run --filter demo test:db` | filter, search, sort, paging, group or option behaviour, the Drizzle package or the demo's SQL changed  |
| `bun run --filter demo e2e`     | a change shows in the demo                                                                              |

- `test:db` and `e2e` use a real database. Read `apps/demo/AGENTS.md` before running either.
- For one unit test file, run `bun test src/<path>` inside its package.
- `FC_RUNS=10000` deepens the property tests.
- Format the files you touched with `bun x prettier --write <paths>`. No script checks formatting.
- `bun run release` publishes to npm, commits and tags. Never run it without `--dry-run` unless the user asks for a release. The three packages share one version, and the script sets it.

## Traps

- Packages and the demo import each other's `dist`, not `src`. Root scripts rebuild it. A command run inside a workspace or with `--filter demo` does not, so run `bun run build` first or you test old code.
- The Playwright suites reuse any server already on their port. `bun run dev` and the demo's `e2e` both use 3040, so a running dev server or an old build is what gets tested. `E2E_PORT` and `BROWSER_PORT` (default 3070) pick another port.
- Turbo hides undeclared environment variables. Add a new one to the task's `env` in `turbo.json`.
- `bun run test` runs the conformance cases on the memory source only. `test:db` runs them on Drizzle. A change to what a query means needs both implementations, a case in `apps/demo/src/lib/grid-conformance`, and both runs.
- `createPersistedLayout` in core's `model/persisted-layout.ts` is turned into an inline script from its own source text. It must not use an import, a module constant or anything else outside its body.
- Read entry points must not reach edit code: core's `index.ts` and `memory.ts`, and the React package's `index.ts` and `ui/index.ts`. The React `./edit` entry loads its session and editors by dynamic import. The `entries.test.ts` files check this and the list of exports.

## Conventions

- Inside `packages/`, relative imports carry their `.ts` or `.tsx` extension. The demo leaves it out and uses `@/` for `src`.
- The React Compiler is on in the React package and the demo. Do not add `useMemo`, `useCallback` or `memo`.
- Read a store or a mutable UI SDK object in render through `useStoreValue` or `useVirtualItems`.
- Every grid component gets its query, rows and source from the provider. Its props carry presentation and callbacks only.
- Use UI SDK for controls: no native `<select>` or date input, no table library. Its docs are in `packages/filter-grid-react/node_modules/@ui-sdk/react/docs`; start with `llms.txt`.
- Core returns codes with params, never sentences. Text a user reads lives in core's `messages/en.json` and is shown through `useFormat()` inside `<bdi>`. A new key also needs an entry in the demo's `src/core/localized/af.json`, or a test fails.
- In the React package's `styles.css`, wrap selectors in `:where()`, use logical properties (`inline-size`, not `width`), take colours from `--ui-*` tokens and never define a `--ui-*` token.
- One user action makes a fixed number of requests, never one per row, group, lane or value.
- A read is a server render or a GET route, never a `"use server"` function. A test checks this across the repo.
- Name functions by what they answer: `list*` a collection, `get*` one item, `resolve*` one choice among several, `normalize*` a cleaned input, `validate*` the problem found.
- Comments are rare. Write a `//` line for a reason the code cannot show; no JSDoc.
