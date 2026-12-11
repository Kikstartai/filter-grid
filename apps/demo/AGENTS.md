<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Demo

- The demo owns its grid functions as application code over `@kikstart/filter-grid-drizzle`: each read is one call to `drizzlePaginate`, `drizzleLanes`, `drizzleOptions` or `drizzleRow` on a Drizzle table in `src/lib/db/schema.ts`, whose column properties are named by field key. `src/lib/grid-conformance` holds the cases the memory source and the Drizzle path must answer alike.
- The orders grid is the reference server grid, its functions object written out in `OrdersQueryProvider` (`orders-provider.tsx`), each entry a `fetch` of its route that returns `response.json()`; a body that is not JSON throws, which the grid shows as `request_failed`. Every read is a GET route handler written as straight-line steps in one `try` (read the query from the URL, call the Drizzle read, answer `Response.json`) with `toProblemResponse` in its `catch`: `/api/orders/rows` (the query as one JSON `query` search param through core's `rowsQueryToSearchParams` and `searchParamsToRowsQuery`), `/api/orders/lanes` (with the transitions from `order_status_transitions` when asked), `/api/orders/options` (the customer and assignee lookups) and `/api/orders/row`; the page renders its skeleton and the browser asks `/api/orders/rows` for the first page, since a server-rendered page would format its dates in the server's zone. A route answers a refusal with its problem as 400, a `query_timeout` as 504, and a failed request or internal fault as 500.
- Reads run as `grid_reader`, which may select the tables the grids read and their lookups. A move is the server action `moveOrders` (`orders-actions.ts`), which calls the security-definer `move_orders` with the intent's `writes` over Drizzle's `db.execute` as `grid_writer`; that role may execute `move_orders` and `edit_orders` and nothing else, and the orders page wires no save; a function refuses as `P0001` with the code as its message and the params as JSON detail, mapped to the grid's problem in `src/lib/database-problem.ts`. The `anonymous` role holds nothing (`0018_server_reads_and_writes.sql`). The pool runs every statement under a 5 s timeout (`DEMO_STATEMENT_TIMEOUT_MS` in `src/lib/db/pool.ts`); an aborted request does not cancel its statement, which the timeout bounds.
- `move_orders` and `edit_orders` live in `apps/demo/db/migrations` (0012, 0013) and are edited only by a new migration. `db/conformance-functions.sql` holds the same checks for the conformance table, loaded into a temporary schema by `conformance-db.test.ts`.
- `/storefront` renders its first page on the server with `drizzlePaginate` as `grid_reader`, and every later page (Load more, a filter) comes from the GET routes `/api/storefront/rows` and `/api/storefront/row`: one read path per grid, so one cursor.
- The orders grid's export is the demo's own function: the browser asks the GET route `/api/orders/export` with the query and the columns, and the route reads the `orders` table as `grid_reader` in one statement of at most 1,000 rows (`PAGE_LIMIT_MAX`), refusing more with `export_too_large`, and answers the CSV. The cap is the demo's choice, keeping one press to one request and one statement.
- The conformance cases run through the memory source in unit tests and through the Drizzle path, writes included, in `test:db`. The memory source and the Drizzle builders are held to the same answers by conformance; an application's own queries outside the builders may drift.
- A sortable text column is declared `COLLATE pg_c_utf8`, so its index serves the code-point order every source sorts by. `orders.updated_at` is kept by a trigger, so every write path stamps it, and `orders.assignee_name` by another from the `assignees` table, whose `order_assignees` view is the assignee lookup.
- A demo page reads like a page in an application: its header holds what is not about the grid (back, brand, theme, title, language) and the row count beside the title, as "Orders · 620 000 rows", so the header sits inside the provider and its skeleton draws the same header; the note follows, and every other grid control (filters, sort, view type, cards per row, views) sits in the `workspace-tools` row under the note.
- A page whose grid follows the URL (orders, right to left, restyled, the parts, localized) reads `searchParams` and hands the query string to its provider inside the `Suspense`, so the static shell keeps the header and skeleton and a link with filters paints its pills and count without a shift; a route that must keep a static shell says `ensureStatic = "shell"`, never `"navigation"`. Such a page answers with its prerendered shell, then streams the grid, so it is never a whole-page cache hit. No page reads a cookie or header.
- An unknown language or part is refused with a 404 by `src/proxy.ts`, on its path alone: a streamed page has sent its 200 before its `notFound()` runs, and Cache Components has no `dynamicParams`, so Next's docs send this check to Proxy.
- A refusal only the demo's backend answers (`query_timeout`, `internal`, `unsupported_character`) has its sentence in `src/lib/grid-messages.ts`, handed to each server grid's provider through `messages`; core's `en.json` holds only the codes the library itself emits.
- A read is a server render or a GET route handler, never a server action; a `"use server"` function only changes data. `apps/demo/src/server-actions.test.ts` fails on a server function whose name reads (`list`, `get`, `read`, `fetch` and the like).
