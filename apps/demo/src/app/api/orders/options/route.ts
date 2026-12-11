import { searchParamsToOptionsQuery } from "@kikstart/filter-grid";
import { drizzleOptions } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orderAssignees, orderCustomers, orders } from "@/lib/db/schema";
import { toProblemResponse } from "@/lib/grid-route";
import { ORDERS_GRID_DEF } from "@/core/orders/orders-grid-def";

const ORDERS_LOOKUPS = {
  customer_id: orderCustomers,
  assignee: orderAssignees,
};

export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const { field, search } = searchParamsToOptionsQuery(params);
    const result = await drizzleOptions(
      getReaderDb(),
      orders,
      ORDERS_GRID_DEF,
      field,
      search,
      ORDERS_LOOKUPS,
    );
    return Response.json(result);
  } catch (error) {
    return toProblemResponse(error, request.signal.aborted);
  }
}
