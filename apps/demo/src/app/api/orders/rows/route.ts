import { searchParamsToRowsQuery } from "@kikstart/filter-grid";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orders } from "@/lib/db/schema";
import { toProblemResponse } from "@/lib/grid-route";
import { ORDERS_GRID_DEF } from "@/core/orders/orders-grid-def";

export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const query = searchParamsToRowsQuery(ORDERS_GRID_DEF, params);
    const result = await drizzlePaginate(
      getReaderDb(),
      orders,
      ORDERS_GRID_DEF,
      query,
    );
    return Response.json(result);
  } catch (error) {
    return toProblemResponse(error, request.signal.aborted);
  }
}
