import { drizzleRow } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { catalogProducts } from "@/lib/db/schema";
import { answerGridRead } from "@/lib/grid-route";
import { STOREFRONT_GRID_DEF } from "@/core/storefront/storefront-grid-def";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, (params) =>
    drizzleRow(
      getReaderDb(),
      catalogProducts,
      STOREFRONT_GRID_DEF,
      params.get("key") ?? "",
    ),
  );
}
