import { readOptionsRequestFromUrl } from "@kikstart/filter-grid";
import { drizzleOptions } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orderAssignees, orderCustomers, orders } from "@/lib/db/schema";
import { answerGridRead } from "@/lib/grid-route";
import { ORDERS_GRID_DEF } from "@/core/orders/orders-grid-def";

const ORDERS_LOOKUPS = {
  customer_id: orderCustomers,
  assignee: orderAssignees,
};

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, (params) => {
    const { field, search } = readOptionsRequestFromUrl(params);
    return drizzleOptions(
      getReaderDb(),
      orders,
      ORDERS_GRID_DEF,
      field,
      search,
      ORDERS_LOOKUPS,
    );
  });
}
