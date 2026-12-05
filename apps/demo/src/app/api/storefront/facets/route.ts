import { answerStorefrontRead } from "@/core/storefront/storefront-route";
import { listStorefrontFacets } from "@/core/storefront/storefront-server";

export async function GET(request: Request): Promise<Response> {
  return answerStorefrontRead(request, listStorefrontFacets);
}
