<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Demo

- The orders grid is the reference server grid, on `createPostgrestSource` over the `orders_grid` view of the Neon Data API. The browser asks `/api/data-token` for a short token signed with `role: anonymous`, and the Data API checks it against `/.well-known/jwks.json`; the public key is committed and the private key lives only in `.env.local`. The anonymous role may read the grid's views, the order statuses (the board embeds the orders under them) and the two conformance tables `test:db` reads through the Data API, and call the security-definer `move_orders`, which writes the ranks core planned under an expected-rank check, and nothing else; all of it is in `apps/demo/db/migrations`, and `move_orders` is generated there by `printMoveFunctionSql` (`db:write-functions`), never edited by hand. `edit_orders`, generated beside it by `printEditFunctionSql`, is granted to no API role. Neon owns the role and its `statement_timeout`; the value it should hold and the Data API's row cap are in the README's Develop section.
- `/storefront` renders its first page on the server with `createSqlSource` under the read-only `grid_reader` role, and every later page (Load more, a category) comes from the same SQL source through the GET routes `/api/storefront/rows`, `/api/storefront/facets` and `/api/storefront/row` (one item by key): one source per grid, so one cursor. A route answers a refusal with its problem as 400, a `query_timeout` as 504, and a failed request or internal fault as 500. `ORDERS_SERVER_DEF` (the orders def on the `orders` table) is what `test:db` runs the SQL source on.
- The conformance cases run through the memory source in unit tests and through the SQL source and the Data API in `test:db`. The move cases run through the memory and SQL sources; the Data API's moves are the orders' functions, checked in `moves-db.test.ts` against the SQL source move for move, so the anonymous role never writes the conformance table.
- A sortable text column is declared `COLLATE pg_c_utf8`, so its index serves the code-point order every source sorts by. `orders.updated_at` is kept by a trigger, so every write path stamps it.
- A read is a server render or a GET route handler, never a server action; a `"use server"` function only changes data. `apps/demo/src/server-actions.test.ts` fails on a server function whose name reads (`list`, `get`, `read`, `fetch` and the like).
