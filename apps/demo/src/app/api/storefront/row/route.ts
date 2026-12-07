import { answerStorefrontRead } from "@/core/storefront/storefront-route";
import { getStorefrontRow } from "@/core/storefront/storefront-server";

export async function GET(request: Request): Promise<Response> {
  return answerStorefrontRead(request, getStorefrontRow);
}
