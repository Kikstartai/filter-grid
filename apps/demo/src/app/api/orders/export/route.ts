import { answerOrdersExport } from "@/core/orders/orders-export-server";
import { executeReaderSql } from "@/lib/pg-executor";

export async function GET(request: Request): Promise<Response> {
  return answerOrdersExport(request, executeReaderSql);
}
