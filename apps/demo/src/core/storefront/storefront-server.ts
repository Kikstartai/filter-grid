import "server-only";

import {
  createGridSource,
  decodeQuery,
  normalizeQuery,
  SourceError,
  type FacetCount,
  type GridRow,
  type PageResult,
  type QueryState,
  validateUserQuery,
} from "@kikstart/filter-grid";
import { createSqlSource, type SqlGridDef } from "@kikstart/filter-grid-sql";

import { executeReaderSql } from "@/lib/pg-executor";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
  STOREFRONT_RELATION,
} from "./storefront-grid-def";

const STOREFRONT_SQL_DEF: SqlGridDef = {
  ...STOREFRONT_GRID_DEF,
  relation: STOREFRONT_RELATION,
};

const source = createGridSource(
  STOREFRONT_GRID_DEF,
  createSqlSource(STOREFRONT_SQL_DEF, executeReaderSql),
);

// A server render has no request to drop, and only a signal that has not aborted lets the source name a timeout query_timeout.
const NEVER = new AbortController().signal;

function decodeStorefrontQuery(params: URLSearchParams): QueryState {
  return decodeQuery(STOREFRONT_GRID_DEF, params);
}

// A source holds a filter only to its field's filter type, so the route, where the user acts, holds the query to the def's filters and the filter cap.
function readUserQuery(params: URLSearchParams): QueryState {
  const query = decodeStorefrontQuery(params);
  const problem = validateUserQuery(
    STOREFRONT_GRID_DEF,
    source.capabilities,
    query,
  );
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return query;
}

export async function readFirstStorefrontPage(
  queryString: string,
): Promise<PageResult> {
  const query = normalizeQuery(
    STOREFRONT_GRID_DEF,
    source.capabilities,
    decodeStorefrontQuery(new URLSearchParams(queryString)),
  );
  return source.fetchPage(query, STOREFRONT_PAGE_SIZE, NEVER);
}

export async function readStorefrontPage(
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<PageResult> {
  return source.fetchPage(readUserQuery(params), STOREFRONT_PAGE_SIZE, signal);
}

export async function listStorefrontFacets(
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<FacetCount[]> {
  return source.fetchFacets(
    readUserQuery(params),
    params.getAll("facet"),
    signal,
  );
}

export async function getStorefrontRow(
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<GridRow | null> {
  return source.fetchRow(params.get("key") ?? "", signal);
}
