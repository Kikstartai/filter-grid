# @kikstart/filter-grid-drizzle

Drizzle builders for a filter-grid server grid. Each builder takes the grid's def, the application's columns (a Drizzle table or view whose column properties are named by field key, or a map of them) and the grid's query, and returns Drizzle conditions or order terms; the `drizzle*` reads run a whole grid read on the database (`PgDb`, any Drizzle Postgres database) and table or view the application passes. The package holds no connection, table, write, auth or route.

```ts
import { and } from "drizzle-orm";
import {
  buildCursor,
  buildFilters,
  buildSearch,
  buildSorts,
  toPage,
} from "@kikstart/filter-grid-drizzle/pg";
import { normalizePageLimit } from "@kikstart/filter-grid";

const limit = normalizePageLimit(query.limit);
const rows = await db
  .select()
  .from(orders)
  .where(
    and(
      buildFilters(ORDERS_GRID_DEF, orders, query),
      buildSearch(ORDERS_GRID_DEF, orders, query),
      buildCursor(ORDERS_GRID_DEF, orders, query),
    ),
  )
  .orderBy(...buildSorts(ORDERS_GRID_DEF, orders, query))
  .limit(limit + 1);
return toPage(ORDERS_GRID_DEF, query, rows, limit);
```

- `buildFilters` refuses a query the def cannot answer (an unknown field, an operator its field does not take, a value past a cap, a period not yet literal) with a `SourceError`, and builds the filters, joined by OR under Match any.
- `buildSearch` matches each word against the def's search fields; `buildSorts` orders by the sort and then the row key; `buildCursor` reads the cursor `toPage` wrote, blanks included.
- A text column the grid sorts or groups by needs a code-point collation (`COLLATE pg_c_utf8` or `"C"`), the order the memory source sorts by.
- A date or datetime column is declared with `mode: "string"` (and a numeric one with `mode: "number"`), so a row holds the wire value a page and its cursor carry, not a JS `Date`.
- `drizzlePaginate` answers a whole `getRows` query (a page, or a group level, with the count and totals it asks for); `drizzleLanes` answers every lane's count and first page in one; `drizzleOptions` answers an open field's options, from a lookup table when the application names one; `drizzleRow` reads one row by key. Each takes the database, the table or view, the def and the query; transitions and writes stay the application's.

Usage is in the [repository README](https://github.com/Kikstartai/filter-grid#readme), the rules it follows in [ARCHITECTURE.md](https://github.com/Kikstartai/filter-grid/blob/main/docs/ARCHITECTURE.md), and what your application must secure in [SECURITY.md](https://github.com/Kikstartai/filter-grid/blob/main/docs/SECURITY.md). The reads return every column of the table or view you pass, so pass one that holds only what the visitor may see.
