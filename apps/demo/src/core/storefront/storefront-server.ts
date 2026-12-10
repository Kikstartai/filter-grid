import "server-only";

import {
  decodeQuery,
  listGridCapabilities,
  normalizeQuery,
  SourceError,
  toLiteralQuery,
  toWireRows,
  validateUserQuery,
  type GridRow,
  type PageResult,
  type QueryState,
  type RowsAnswer,
  type RowsRequest,
} from "@kikstart/filter-grid";
import { sqlRows } from "@/lib/grid-sql";

import { executeReaderSql } from "@/lib/pg-executor";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
  STOREFRONT_RELATION,
} from "./storefront-grid-def";

const STOREFRONT_CAPABILITIES = listGridCapabilities(STOREFRONT_GRID_DEF);

function toRowsRequest(query: QueryState): RowsRequest {
  return {
    ...toLiteralQuery(STOREFRONT_GRID_DEF, query, new Date()),
    limit: STOREFRONT_PAGE_SIZE,
    want: {},
  };
}

// The route, where the user acts, holds the query to the def's filters and the filter cap before any SQL is printed.
export function readStorefrontRequest(params: URLSearchParams): RowsRequest {
  const query = decodeQuery(STOREFRONT_GRID_DEF, params);
  const problem = validateUserQuery(
    STOREFRONT_GRID_DEF,
    STOREFRONT_CAPABILITIES,
    query,
  );
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return toRowsRequest(query);
}

export function toStorefrontPage(answer: RowsAnswer): PageResult {
  if (!("rows" in answer)) {
    throw new Error("the storefront reads rows, never a group level");
  }
  return {
    rows: toWireRows(STOREFRONT_GRID_DEF, answer.rows),
    nextCursor: answer.nextCursor,
  };
}

export function toStorefrontRow(row: GridRow | null): GridRow | null {
  return row ? toWireRows(STOREFRONT_GRID_DEF, [row])[0] : null;
}

export async function readFirstStorefrontPage(
  queryString: string,
): Promise<PageResult> {
  const query = normalizeQuery(
    STOREFRONT_GRID_DEF,
    STOREFRONT_CAPABILITIES,
    decodeQuery(STOREFRONT_GRID_DEF, new URLSearchParams(queryString)),
  );
  return toStorefrontPage(
    await sqlRows(
      executeReaderSql,
      STOREFRONT_RELATION,
      STOREFRONT_GRID_DEF,
      toRowsRequest(query),
    ),
  );
}
