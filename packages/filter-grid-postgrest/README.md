# @kikstart/filter-grid-postgrest

A filter-grid source over PostgREST (Supabase, the Neon Data API, or your own). `createPostgrestSource(def, client, options)` turns a grid def and a PostgREST client into `GridFunctions` over one view or table. The client is typed by its shape, so `@supabase/postgrest-js` or a Supabase client fits without the package depending on either. Auth belongs to the application: a client that sends its own token is a client.

```ts
import { PostgrestClient } from "@supabase/postgrest-js";
import { createPostgrestSource } from "@kikstart/filter-grid-postgrest";

const client = new PostgrestClient(DATA_API_URL, { fetch: fetchWithToken });

const functions = createPostgrestSource(ORDERS_GRID_DEF, client, {
  relation: "orders_grid",
  lanes: { relation: "order_statuses", value: "code" },
  changeLane: { rpc: "move_orders" },
  reorderRow: { rpc: "move_orders" },
  transitions: {
    relation: "order_status_transitions",
    from: "from_code",
    to: "to_code",
  },
  lookups: {
    customer_id: {
      relation: "order_customers",
      value: "value",
      label: "label",
    },
  },
});
```

- **Filters, the search and the keyset** are core's `Condition` (`buildQueryCondition`, `buildKeysetCondition`), printed in PostgREST's filter syntax; the package decides syntax only.
- **Rows** page by keyset over the sort columns and the key (core's `listOrderKeys`). The cursor is this source's own: hand it back only to the same source.
- **The search** is one `or` per word, ANDed: `ilike` on the text fields and `eq` on the number fields the word parses as.
- **count** asks PostgREST for an exact count (`Prefer: count=exact`) and clamps it to core's `COUNT_CAP` (10,000), marking it capped when it goes over; Exact count leaves it unclamped. **laneCounts** is one aggregate grouped by the lane field, each lane clamped to the cap the same way. An estimate is never used: the planner's guess can sit under the cap when far more rows match. The database's statement timeout bounds a slow count as `query_timeout`. **totals** (the exact decimal sum), **facets** (one aggregate per named field) and **groups** read aggregates, so the API must allow them (`db-aggregates-enabled`).
- **laneRows**, the board's first page of every lane, is one read of the lane relation named in `lanes` (`{ relation, value }`, one row per lane value, which the grid relation's lane column references by a foreign key) with the grid relation embedded: PostgREST filters, orders and limits an embedded resource per parent, so each lane gets its own page, one row past the limit, under the grid's filters (resource embedding with `referencedTable`). The role reads the lane relation too. Without `lanes` the source has no `laneRows`, and the board is unavailable.
- **groups** are counted, ordered and cut by the database, one level per request: one aggregate read ordered by `count()` then the value (core's `GROUP_KEEP_ORDER`) with a limit of `GROUP_LIMIT + 1`, so the extra row says the list was cut, and a second read for the blank rows, since PostgREST groups null and empty text apart. Expanding a parent asks again under its filters.
- **export** is one capped count and one read: a count past core's `EXPORT_CEILING` (lowered with `exportCeiling`) refuses with `export_too_large` before any row is read, and otherwise every row is read with `limit` the ceiling, which needs the Data API's maximum rows at 10,000 or more.
- **Text** orders by the column's collation, which PostgREST cannot override: declare a sortable text column `COLLATE pg_c_utf8`. A text match holding `*` is refused with `unsupported_character`, since PostgREST reads every `*` as a wildcard.
- **Moves**: `changeLane` and `reorderRow` call an RPC `(writes jsonb)` with the `MoveWrite[]` core planned (one function can serve both); `transitions` reads a relation of allowed pairs. Core computes every rank and checks the list first; the function only checks and writes, refusing `unknown_row`, then `move_conflict`, then `transition_refused`, as the other sources do (see the function below). **Edits** run only through an RPC `(edits)`, so the database checks them.
- **options** answer a field labelled by another column from the relation named in `lookups`, in label order; a field labelled by itself lists its distinct values from the grid relation. A list of `values` reads all their labels in one request (`in.(…)`).
- **Refusals**: a function that raises its code as the message and its params as JSON in the detail reaches the grid as that code and those params. A statement timeout (`57014`) is refused as `query_timeout` with `statementTimeoutMs`, as the SQL source refuses one; the source checks no index list, so the database's timeout decides what is too expensive.
- **Limits**: core's page clamp, count cap and export ceiling only shape the requests this source sends; anyone holding the token can send others. An application that exposes a role to the public sets a statement timeout on that role and a maximum-rows cap on the API, so the database and the API bound what the role can ask.

### The move function

The function holds no rank arithmetic: it locks the rows in key order, checks each still holds `expected` and each lane step, and writes only when all of it holds. The demo's, for an `orders` table read through an `orders_grid` view:

```sql
CREATE OR REPLACE FUNCTION move_orders(writes jsonb)
RETURNS SETOF orders_grid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ids uuid[];
  expects numeric[];
  ranks numeric[];
  lanes text[];
  refused text;
  changed uuid[];
BEGIN
  IF jsonb_typeof(writes) IS DISTINCT FROM 'array' OR jsonb_array_length(writes) = 0 THEN
    RAISE EXCEPTION 'invalid_value' USING DETAIL = '{"field":"writes"}';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(writes) e(value)
    WHERE jsonb_typeof(e.value) IS DISTINCT FROM 'object' OR e.value->>'id' IS NULL
  ) THEN
    RAISE EXCEPTION 'invalid_value' USING DETAIL = '{"field":"writes"}';
  END IF;
  SELECT array_agg((e.value->>'id')::uuid ORDER BY e.at),
    array_agg((e.value->>'expected')::numeric ORDER BY e.at),
    array_agg((e.value->>'rank')::numeric ORDER BY e.at),
    array_agg(e.value->>'lane' ORDER BY e.at)
  INTO ids, expects, ranks, lanes
  FROM jsonb_array_elements(writes) WITH ORDINALITY e(value, at);
  IF (SELECT count(DISTINCT x) FROM unnest(ids) x) <> cardinality(ids) THEN
    RAISE EXCEPTION 'invalid_value' USING DETAIL = '{"field":"id"}';
  END IF;
  PERFORM 1 FROM orders o WHERE o.id = ANY(ids) ORDER BY o.id FOR UPDATE OF o;
  IF NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = ids[1]) THEN
    RAISE EXCEPTION 'unknown_row' USING DETAIL = json_build_object('id', ids[1])::text;
  END IF;
  IF (
    SELECT count(*) FROM orders o
    JOIN unnest(ids, expects) AS w(id, expected) ON w.id = o.id
    WHERE o.rank IS NOT DISTINCT FROM w.expected
  ) <> cardinality(ids) THEN
    RAISE EXCEPTION 'move_conflict' USING DETAIL = '{}';
  END IF;
  SELECT w.lane INTO refused FROM orders o
  JOIN unnest(ids, lanes) AS w(id, lane) ON w.id = o.id
  WHERE w.lane IS NOT NULL AND w.lane <> o.status_code AND NOT EXISTS (
    SELECT 1 FROM order_status_transitions x
    WHERE x.from_code = o.status_code AND x.to_code = w.lane
  )
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'transition_refused'
      USING DETAIL = json_build_object('to', refused)::text;
  END IF;
  WITH written AS (
    UPDATE orders o SET rank = w.rank, status_code = coalesce(w.lane, o.status_code)
    FROM unnest(ids, expects, ranks, lanes) AS w(id, expected, rank, lane)
    WHERE o.id = w.id AND (w.rank IS DISTINCT FROM w.expected OR w.lane IS NOT NULL)
    RETURNING o.id
  )
  SELECT array_agg(written.id) INTO changed FROM written;
  RETURN QUERY SELECT * FROM orders_grid g WHERE g.id = ANY(changed);
END
$$;

REVOKE ALL ON FUNCTION move_orders(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION move_orders(jsonb) TO anonymous;
```

The translator is one file, `src/postgrest.ts`. The conformance cases from `@kikstart/filter-grid/conformance` run against the demo's Data API in its `test:db`.
