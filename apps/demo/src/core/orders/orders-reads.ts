import "server-only";

import {
  readLanesRequestFromUrl,
  type LanesAnswer,
} from "@kikstart/filter-grid";
import { drizzleLanes } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orders, orderStatusTransitions } from "@/lib/db/schema";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

// The board's lanes and, when asked, the status moves the transitions table allows, read side by side.
export async function readOrdersLanes(
  params: URLSearchParams,
): Promise<LanesAnswer> {
  const db = getReaderDb();
  const request = readLanesRequestFromUrl(ORDERS_GRID_DEF, params);
  const [answer, transitions] = await Promise.all([
    drizzleLanes(db, orders, ORDERS_GRID_DEF, request),
    request.includeTransitions
      ? db.select().from(orderStatusTransitions)
      : null,
  ]);
  return transitions === null
    ? answer
    : {
        ...answer,
        transitions: transitions.map(({ from, to }): [string, string] => [
          from,
          to,
        ]),
      };
}
