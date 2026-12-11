import { searchParamsToLanesQuery } from "@kikstart/filter-grid";
import { drizzleLanes } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orders, orderStatusTransitions } from "@/lib/db/schema";
import { toProblemResponse } from "@/lib/grid-route";
import { ORDERS_GRID_DEF } from "@/core/orders/orders-grid-def";

// The board's lanes and, when asked, the status moves the transitions table allows, read side by side.
export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const query = searchParamsToLanesQuery(ORDERS_GRID_DEF, params);
    const db = getReaderDb();
    const [result, transitions] = await Promise.all([
      drizzleLanes(db, orders, ORDERS_GRID_DEF, query),
      query.includeTransitions
        ? db.select().from(orderStatusTransitions)
        : null,
    ]);
    if (transitions === null) {
      return Response.json(result);
    }
    return Response.json({
      ...result,
      transitions: transitions.map(({ from, to }) => [from, to]),
    });
  } catch (error) {
    return toProblemResponse(error, request.signal.aborted);
  }
}
