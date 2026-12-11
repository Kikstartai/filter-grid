# @kikstart/filter-grid-drizzle

Drizzle builders for a filter-grid server grid. Each builder takes the grid's def, the application's columns (a Drizzle table whose column properties are named by field key, or a map of them) and the grid request, and returns Drizzle conditions or order terms; the `drizzle*` reads run a whole grid read on the database and table the application passes. The package holds no connection, table, write, auth or route.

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

const limit = normalizePageLimit(request.limit);
const rows = await db
  .select()
  .from(orders)
  .where(
    and(
      buildFilters(ORDERS_GRID_DEF, orders, request),
      buildSearch(ORDERS_GRID_DEF, orders, request),
      buildCursor(ORDERS_GRID_DEF, orders, request),
    ),
  )
  .orderBy(...buildSorts(ORDERS_GRID_DEF, orders, request))
  .limit(limit + 1);
return toPage(ORDERS_GRID_DEF, request, rows, limit);
```

- `buildFilters` refuses a request the def cannot answer (an unknown field, an operator its field does not take, a value past a cap, a period not yet literal) with a `SourceError`, and builds the filters, joined by OR under Match any.
- `buildSearch` matches each word against the def's search fields; `buildSorts` orders by the sort and then the row key; `buildCursor` reads the cursor `toPage` wrote, blanks included.
- A text column the grid sorts or groups by needs a code-point collation (`COLLATE pg_c_utf8` or `"C"`), the order the memory source sorts by.
- A date or datetime column is declared with `mode: "string"` (and a numeric one with `mode: "number"`), so a row holds the wire value a page and its cursor carry, not a JS `Date`.
- `drizzlePaginate` answers a whole `getRows` request (a page, or a group level, with the count and totals it asks for); `drizzleLanes` answers every lane's count and first page in one; `drizzleOptions` answers an open field's options, from a lookup table when the application names one; `drizzleRow` reads one row by key. Each takes the database, the table, the def and the request; transitions and writes stay the application's.
- `drizzleOptions` compares labels with `collate "pg_c_utf8"`, since a lookup label is built text with no column collation.
- The memory source and the Drizzle builders are held to the same answers by conformance; an application's own queries outside the builders may drift.
