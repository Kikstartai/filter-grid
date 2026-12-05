import { answerStorefrontRead } from "@/core/storefront/storefront-route";
import { readStorefrontPage } from "@/core/storefront/storefront-server";

export async function GET(request: Request): Promise<Response> {
  return answerStorefrontRead(request, readStorefrontPage);
}
