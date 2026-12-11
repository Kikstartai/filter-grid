import "server-only";

import {
  decodeQuery,
  DEFAULT_PAGE_SIZE,
  getViewTypeUrlName,
  listGridCapabilities,
  normalizeQuery,
  type PageResult,
} from "@kikstart/filter-grid";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orders } from "@/lib/db/schema";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

const ORDERS_CAPABILITIES = listGridCapabilities(ORDERS_GRID_DEF);

// The board and a grouped table read their own first answer, so only a page of rows is rendered on the server.
export async function readFirstOrdersPage(
  queryString: string,
): Promise<PageResult | undefined> {
  const params = new URLSearchParams(queryString);
  const query = normalizeQuery(
    ORDERS_GRID_DEF,
    ORDERS_CAPABILITIES,
    decodeQuery(ORDERS_GRID_DEF, params),
  );
  if (
    query.group.length > 0 ||
    params.get(getViewTypeUrlName("")) === "board"
  ) {
    return undefined;
  }
  const answer = await drizzlePaginate(getReaderDb(), orders, ORDERS_GRID_DEF, {
    ...query,
    limit: DEFAULT_PAGE_SIZE,
  });
  return "rows" in answer
    ? { rows: answer.rows, nextCursor: answer.nextCursor }
    : undefined;
}
