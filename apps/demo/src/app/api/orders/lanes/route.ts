import { answerGridRead } from "@/lib/grid-route";
import { readOrdersLanes } from "@/core/orders/orders-reads";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, readOrdersLanes);
}
