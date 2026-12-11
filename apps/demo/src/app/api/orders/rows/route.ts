import { readRowsRequestFromUrl } from "@kikstart/filter-grid";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orders } from "@/lib/db/schema";
import { answerGridRead } from "@/lib/grid-route";
import { ORDERS_GRID_DEF } from "@/core/orders/orders-grid-def";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, (params) =>
    drizzlePaginate(
      getReaderDb(),
      orders,
      ORDERS_GRID_DEF,
      readRowsRequestFromUrl(ORDERS_GRID_DEF, params),
    ),
  );
}
