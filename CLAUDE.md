# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

filter-grid is a composable data grid: three published packages (`@kikstart/*`) and a Next.js demo, in one bun and Turborepo workspace. The Design section of `README.md` states how the grid behaves, as rules with their reasons. Read the rules for the part you are changing, and update them in the same change when behaviour changes.

## Commands

Run from the repo root. Turbo builds the packages a task depends on first.

| Command                                             | Run it when                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `bun run typecheck`, `bun run lint`, `bun run test` | every change; none needs a database                                                                     |
| `bun run test:browser`                              | the React package or core's `./ui` changed: popups, clicks, drags and focus are tested in real browsers |
| `bun run --filter demo test:db`                     | query semantics, the Drizzle package or the demo's SQL changed (uses the database)                      |
| `bun run --filter demo e2e`                         | a change shows in the demo (uses the database)                                                          |
| `bun run --filter demo e2e:dev`                     | checking for problems only `next dev` reports, such as hydration errors                                 |
| `bun run dev`                                       | to serve the demo on port 3040; needs `apps/demo/.env.local`                                            |

- One unit test file: `bun test src/<path>` inside its package; add `-t "<name>"` for one test.
- One e2e file: `bun x playwright test <file> --project=read` in `apps/demo`. Phone tests use `--project=mobile`; `--project=board` runs all of `read` first unless you add `--no-deps`.
- `FC_RUNS=10000` deepens the fast-check property tests.
- Format touched files with `bun x prettier --write <paths>`; no script checks formatting.
- `bun run release <version>` publishes to npm, commits and tags. Never run it without `--dry-run` unless the user asks for a release.

## Architecture

- `packages/filter-grid` (core) decides every rule: what a filter means, order, blanks, paging, what may be edited or moved. `src/model` holds the grid def, query, URL codec, validation, stores and in-memory source; `src/edit` the drafts and edit session; `src/messages` the text; `src/ui` composes `@ui-sdk/core` into framework-free grid behaviours. It may not import React, `pg` or Drizzle, and `intl-messageformat` is its only runtime dependency (`purity.test.ts`).
- `packages/filter-grid-react` renders core's decisions with UI SDK components. It never restates a rule and never re-exports a core symbol.
- `packages/filter-grid-drizzle` turns a grid request into Drizzle conditions, order terms and reads, run on the database the application passes in.
- `apps/demo` is an example application. Its domain (orders, customers), routes, SQL and roles do not belong in the packages.

A grid starts from a def: plain data in a `*_GRID_DEF` constant listing fields, filters, sorts and groups. `FilterGridProvider` calls core's `createGridStores`, which builds stores that live outside React. State flows one way: action, query store, then the stores that load rows, groups, lanes and summaries; the query store also writes the URL. Components read everything from the provider, and their props carry only presentation and callbacks.

Data comes either from `rows` (a client grid, run by core's memory source) or from `GridFunctions` (a server grid, where the application owns storage, auth, writes and limits). The memory source and the Drizzle package are two implementations of the same query semantics. A change to what a query means needs both, a case in `apps/demo/src/lib/grid-conformance`, and both `test` (memory) and `test:db` (Drizzle).

## Traps

- Packages and the demo import each other's `dist`, not `src`. Root scripts rebuild it; a command run inside a workspace or with `--filter demo` does not, so run `bun run build` first or you test old code.
- Playwright reuses any server already on its port. `dev` and `e2e` share 3040, so a running dev server or an old build is what gets tested. `E2E_PORT` and `BROWSER_PORT` (default 3070) pick another. `e2e:dev` uses 3041, but Next allows one dev server per project: set `E2E_DEV_PORT` to the running one.
- Turbo hides undeclared environment variables: add a new one to the task's `env` in the root or workspace `turbo.json`.
- `createPersistedLayout` in core's `model/persisted-layout.ts` becomes an inline script from its own source text, so it must reference nothing outside its body.
- Core's `index.ts` and `memory.ts`, and the React package's `index.ts` and `ui/index.ts`, must not reach edit code. The React `./edit` entry loads its session and editors by dynamic import. Both `entries.test.ts` files check this and the export lists.

## Conventions

- Before writing Next.js code, read the relevant guide in `apps/demo/node_modules/next/dist/docs/`. It matches the installed version, which may differ from what you remember.
- Relative imports inside `packages/` carry their `.ts` or `.tsx` extension. The demo omits it and uses `@/` for `src`.
- The React Compiler is on in the React package and the demo: do not add `useMemo`, `useCallback` or `memo`. Read stores and mutable UI SDK objects in render through `useStoreValue` or `useVirtualItems`.
- Use UI SDK for controls: no native `<select>` or date input, no table library. Its docs are in `packages/filter-grid-react/node_modules/@ui-sdk/react/docs`.
- Core returns problem codes with params, never sentences. Text a user reads lives in core's `messages/en.json`; a new key also needs an entry in the demo's `src/core/localized/af.json`.
- One user action makes a fixed number of requests, never one per row, group, lane or value.
- A read is a server render or a GET route, never a `"use server"` function (`server-actions.test.ts` checks this).

## Demo

- `apps/demo/.env.local` sets `FILTER_GRID_DATABASE_URL` (Postgres), the one database that `test:db`, `e2e` and the setup scripts all use.
- `db:setup` creates the schema and seeds about 620,000 orders; `db:migrate` skips the seeding. Both write to that database, so ask the user first.
- Every run reapplies all of `db/migrations` in name order, with no record of what ran. Add a new file that is safe to run twice; do not edit an earlier one.
- `test:db` creates and drops a real table, and `e2e` moves real orders and puts them back, so a failed run can leave one moved. Do not run them together.
- Text columns a grid sorts by need `COLLATE pg_c_utf8`.
- Read through `getReaderDb()` and write through `getWriterDb()` (`src/lib/db/drizzle.ts`). `grid_reader` can only read and `grid_writer` can only call the write functions, so a new table or function needs its `GRANT` in a migration.
- e2e specs import `test` from `e2e/fixtures.ts`, which fails a test on browser console errors.
- Cache Components are on. Where a route exports `ensureStatic`, fix a failing build by moving the request read, not by removing the export. `/storefront` sets `instant = false` on purpose, so its first page is in the HTML.
