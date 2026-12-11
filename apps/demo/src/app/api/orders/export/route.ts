import { answerOrdersExport } from "@/core/orders/orders-export-server";

export async function GET(request: Request): Promise<Response> {
  return answerOrdersExport(request);
}
