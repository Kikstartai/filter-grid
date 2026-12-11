import "server-only";

import {
  decodeQuery,
  listGridCapabilities,
  normalizeQuery,
  type PageResult,
} from "@kikstart/filter-grid";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { catalogProducts } from "@/lib/db/schema";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

const STOREFRONT_CAPABILITIES = listGridCapabilities(STOREFRONT_GRID_DEF);

export async function readFirstStorefrontPage(
  queryString: string,
): Promise<PageResult> {
  const query = normalizeQuery(
    STOREFRONT_GRID_DEF,
    STOREFRONT_CAPABILITIES,
    decodeQuery(STOREFRONT_GRID_DEF, new URLSearchParams(queryString)),
  );
  const answer = await drizzlePaginate(
    getReaderDb(),
    catalogProducts,
    STOREFRONT_GRID_DEF,
    { ...query, group: [], limit: STOREFRONT_PAGE_SIZE },
  );
  return "rows" in answer
    ? { rows: answer.rows, nextCursor: answer.nextCursor }
    : { rows: [], nextCursor: null };
}
