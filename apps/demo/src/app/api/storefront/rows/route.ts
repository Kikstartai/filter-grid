import { readRowsRequestFromUrl } from "@kikstart/filter-grid";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { catalogProducts } from "@/lib/db/schema";
import { answerGridRead } from "@/lib/grid-route";
import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "@/core/storefront/storefront-grid-def";

// The storefront pages by its own size, whatever the request asks.
export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, (params) =>
    drizzlePaginate(getReaderDb(), catalogProducts, STOREFRONT_GRID_DEF, {
      ...readRowsRequestFromUrl(STOREFRONT_GRID_DEF, params),
      limit: STOREFRONT_PAGE_SIZE,
    }),
  );
}
