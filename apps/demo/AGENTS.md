# demo

The example application for filter-grid. Its routes, SQL and roles are demo code, not the library's design.

## Database

- `apps/demo/.env.local` must set `FILTER_GRID_DATABASE_URL` (Postgres). Every script below uses that one database, so treat it as shared.
- `bun run --filter demo db:setup` creates the schema and seeds about 620,000 orders. `db:migrate` skips the seeding. Both write to the database: ask the user first.
- No table records which migrations ran. Each run applies every file in `db/migrations` again, in name order, so a new file must be safe to run twice. Add a file; do not edit an earlier one to change its result.
- A text column a grid sorts by needs `COLLATE pg_c_utf8`. In `src/lib/db/schema.ts`, name columns by field key and declare dates with `mode: "string"`.

## Tests

- Run `bun run build` first for `test:db` and `e2e`; neither builds anything.
- `test:db` rolls back its changes to orders, but it creates and drops a real table.
- `e2e` moves real orders on the board and puts them back, so a failed run can leave one moved. The `board` project runs after `read` for this reason. Do not run `e2e` beside `test:db`.
- For one e2e file, run `bun x playwright test <file> --project=read` in `apps/demo`. Phone tests use `--project=mobile`. `--project=board` runs all of `read` first unless you add `--no-deps`.
- e2e specs import `test` from `e2e/fixtures.ts`, which fails a test on any browser console error.
- `bun run --filter demo e2e:dev` checks for problems only `next dev` reports, such as hydration errors. It uses port 3041. Next allows one dev server per project, so set `E2E_DEV_PORT` to the running one.

## Data access

- Read through `getReaderDb()` and write through `getWriterDb()` in `src/lib/db/drizzle.ts`. The reader role cannot write. The writer role can only call the SQL functions that move and edit orders.
- A new table needs a `GRANT SELECT` to `grid_reader`, and a new write function a `GRANT EXECUTE` to `grid_writer`, in a migration.
- Read routes parse the request with core's `searchParamsTo*Query` before any SQL, and answer errors with `toProblemResponse`.

## Pages

- Cache Components are on (`cacheComponents` in `next.config.ts`). Several routes export `ensureStatic`: `"shell"` allows request data only inside `<Suspense>`, `"navigation"` allows none. Fix a failing build by moving the read, not by removing the export. `/storefront` sets `instant = false` on purpose: its first page must be in the HTML.
- `src/proxy.ts` answers 404 for unknown `/localized/*` and `/parts/*` segments, because a streamed page has already sent 200 by the time `notFound()` runs.
