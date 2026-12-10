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
  type RowsInput,
} from "@kikstart/filter-grid";
import { sqlPaginate } from "@/lib/grid-sql";

import { executeReaderSql } from "@/lib/pg-executor";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
  STOREFRONT_PAGINATION,
} from "./storefront-grid-def";

const STOREFRONT_CAPABILITIES = listGridCapabilities(STOREFRONT_GRID_DEF);

function toRowsInput(query: QueryState): RowsInput {
  return {
    ...toLiteralQuery(STOREFRONT_GRID_DEF, query, new Date()),
    limit: STOREFRONT_PAGE_SIZE,
  };
}

// The route, where the user acts, holds the query to the def's filters and the filter cap before any SQL is printed.
export function readStorefrontRequest(params: URLSearchParams): RowsInput {
  const query = decodeQuery(STOREFRONT_GRID_DEF, params);
  const problem = validateUserQuery(
    STOREFRONT_GRID_DEF,
    STOREFRONT_CAPABILITIES,
    query,
  );
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return toRowsInput(query);
}

export function toStorefrontPage(page: PageResult): PageResult {
  return { ...page, rows: toWireRows(STOREFRONT_GRID_DEF, page.rows) };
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
    await sqlPaginate(
      executeReaderSql,
      STOREFRONT_PAGINATION,
      toRowsInput(query),
    ),
  );
}
