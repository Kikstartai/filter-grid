import { answerGridRead } from "@/lib/grid-route";
import { readStorefrontPage } from "@/core/storefront/storefront-server";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, readStorefrontPage);
}
