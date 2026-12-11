import "server-only";

import {
  defaultQuery,
  DEFAULT_PAGE_SIZE,
  readGridQuery,
  type PageResult,
} from "@kikstart/filter-grid";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orders } from "@/lib/db/schema";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

// The board, a grouped table and a period (which needs the browser's today and zone) read their own first answer, and so does a query the database refuses, so the browser shows its problem.
export async function readFirstOrdersPage(
  queryString: string,
): Promise<PageResult | undefined> {
  const query = {
    ...defaultQuery(ORDERS_GRID_DEF),
    ...readGridQuery(ORDERS_GRID_DEF, queryString),
  };
  if (
    query.viewType === "board" ||
    query.group.length > 0 ||
    query.filters.some((filter) => filter.op === "in_period")
  ) {
    return undefined;
  }
  try {
    const answer = await drizzlePaginate(
      getReaderDb(),
      orders,
      ORDERS_GRID_DEF,
      { ...query, limit: DEFAULT_PAGE_SIZE },
    );
    return "rows" in answer
      ? { rows: answer.rows, nextCursor: answer.nextCursor }
      : undefined;
  } catch {
    return undefined;
  }
}
