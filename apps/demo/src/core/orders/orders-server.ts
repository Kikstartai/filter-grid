import "server-only";

import {
  decodeQuery,
  DEFAULT_PAGE_SIZE,
  getViewTypeUrlName,
  listGridCapabilities,
  normalizeQuery,
  SourceError,
  validateUserQuery,
  type PageResult,
  type QueryState,
  type RowsRequest,
} from "@kikstart/filter-grid";
import { getReaderDb } from "@/lib/db/drizzle";
import { orders } from "@/lib/db/schema";
import { drizzleRows } from "@/lib/grid-drizzle/drizzle-rows";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

const ORDERS_CAPABILITIES = listGridCapabilities(ORDERS_GRID_DEF);

// The route, where the user acts, holds the query to the def's filters and the filter cap before any SQL is built.
export function readOrdersQuery(params: URLSearchParams): QueryState {
  const query = decodeQuery(ORDERS_GRID_DEF, params);
  const problem = validateUserQuery(
    ORDERS_GRID_DEF,
    ORDERS_CAPABILITIES,
    query,
  );
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return query;
}

export function readOrdersRowsRequest(params: URLSearchParams): RowsRequest {
  return {
    ...readOrdersQuery(params),
    limit: Number(params.get("limit") ?? DEFAULT_PAGE_SIZE),
    includeCount: params.get("count") === "1",
    includeTotals: params.get("totals") === "1",
  };
}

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
  const answer = await drizzleRows(getReaderDb(), orders, ORDERS_GRID_DEF, {
    ...query,
    limit: DEFAULT_PAGE_SIZE,
  });
  return "rows" in answer
    ? { rows: answer.rows, nextCursor: answer.nextCursor }
    : undefined;
}
