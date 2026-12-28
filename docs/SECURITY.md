# Security

## Reporting a vulnerability

Do not put the details in a public issue. Open an issue that says only that you have a security report, and a maintainer will arrange a private way to send it.

## Threat model

filter-grid is a UI library and a set of query builders. It runs in the visitor's browser and inside the application's own server code. The attacker to plan for is a visitor who skips the UI and sends their own requests, or who sends someone a crafted link. The library keeps their input from becoming SQL or script. Deciding who may read or change a row is the application's job.

### What is untrusted

- **The page's address:** filters, search, sort, view type and the open row, since anyone can write a link.
- **Every request a grid function receives.** A route or server action must assume the grid never ran.
- **Cell values,** which other people may have typed.
- **Typed and pasted text, and what is in local storage.**

The def, the messages, the `cells` and `card` components and the props are the application's code, and are trusted.

### What the library guarantees

- **A query is checked before SQL is built.** `searchParamsToRowsQuery` and `searchParamsToLanesQuery` refuse a wrong shape, an unknown field, an operator the field does not take and a malformed value. `searchParamsToOptionsQuery` checks the shape, and the source checks the field.
- **Values are bound, never joined into SQL.** `sql.raw` is used only for a column's type, which comes from the application's schema. Do not use it for anything a request carries.
- **Page size is capped** at `PAGE_LIMIT_MAX` by the Drizzle reads and the memory source.
- **Cell values render as text.** `LinkCell` draws a link only when `isSafeHref` accepts it, so a stored `javascript:` or `//host` value stays text.
- **A CSV cell that starts like a formula is neutralised** (`encodeCsvCell`).
- **The one inline script is fixed text.** The def's part travels as an attribute, stored layouts are normalised against the def, and the script takes a nonce: [Content security policy](../README.md#content-security-policy).

### What the application must do

- **Decide who may read which rows.** A scope (`withScope`) runs in the browser and is a convenience; a visitor can leave it out. Enforce row access on the server, in every read, the single row and the options included. The ready-made `drizzle*` reads take no condition of your own, so give them a view or a database with row-level security, or write the query yourself and `and()` your condition beside `buildFilters`. Do not append a filter to the query's `filters`: under Match any it is joined by OR.
- **Pass only columns the visitor may see.** The Drizzle reads return every column of the table or view they are given, including ones the def does not name, and `hidden` only hides a column on screen. Give them a view when the table holds more.
- **Expect any field in the def to be queried.** A read route is held to what a source can read, not to the def's `filters` and `sorts`, because the grid adds scope and group filters of its own.
- **Check every write on the server:** the caller, the row, the field, the value and the lane step. `editable`, `editLimit` and the transitions shape the UI only.
- **Bound the cost:** a statement timeout, rate limits and any cap on the number of filters. `FILTER_MAX` holds in the browser, not in a read route.
- **Answer unknown errors with a plain code,** so a database message never reaches the visitor.

## The demo

These are deliberate. Do not "fix" them, and do not copy them into an application with real data.

- **There is no sign-in.** Every page and route is public, and the orders are seeded, not real.
- **Anyone can move orders.** `moveOrders` does not check its caller. What bounds it is the database: `move_orders` checks the shape of the writes, caps them at 1,000, and refuses stale moves and steps the transitions table does not allow.
- **There is no rate limit.** A 5 second statement timeout and an 8 connection pool per role bound the load.

These protect it, and must stay:

- **Two roles.** Reads run as `grid_reader`, which can only select. Writes run as `grid_writer`, which can only execute the write functions. Never grant a table write to either, and grant `anonymous` nothing.
- **Write functions pin their `search_path`,** because they run as their owner (`SECURITY DEFINER`), and `EXECUTE` is revoked from `PUBLIC`.
- **`toGridProblem` turns an unknown error into `request_failed`.**
- **The connection string stays in `.env.local`,** never in a `NEXT_PUBLIC_` variable or a commit.
