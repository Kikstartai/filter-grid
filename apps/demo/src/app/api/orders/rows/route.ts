import { sqlRows } from "@/lib/grid-sql";
import { answerGridRead } from "@/lib/grid-route";
import { executeReaderSql } from "@/lib/pg-executor";
import { ORDERS_GRID_DEF } from "@/core/orders/orders-grid-def";
import { readOrdersRowsRequest } from "@/core/orders/orders-server";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, (params, signal) =>
    sqlRows(
      executeReaderSql,
      "orders",
      ORDERS_GRID_DEF,
      readOrdersRowsRequest(params),
      signal,
    ),
  );
}
