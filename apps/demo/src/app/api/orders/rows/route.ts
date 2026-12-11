import { sqlRows } from "@/lib/grid-sql";
import { getReaderDb } from "@/lib/db/drizzle";
import { orders } from "@/lib/db/schema";
import { drizzleRows } from "@/lib/grid-drizzle/drizzle-rows";
import { answerGridRead } from "@/lib/grid-route";
import { executeReaderSql } from "@/lib/pg-executor";
import { ORDERS_GRID_DEF } from "@/core/orders/orders-grid-def";
import { readOrdersRowsRequest } from "@/core/orders/orders-server";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, (params, signal) => {
    const asked = readOrdersRowsRequest(params);
    return asked.group.length > 0
      ? sqlRows(executeReaderSql, "orders", ORDERS_GRID_DEF, asked, signal)
      : drizzleRows(getReaderDb(), orders, ORDERS_GRID_DEF, asked);
  });
}
