import "server-only";

import {
  createServerSource,
  decodeQuery,
  normalizeQuery,
  type FacetCount,
  type PageResult,
  type QueryState,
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
  indexes: [
    { filter: [], sort: ["name"] },
    { filter: [], sort: ["price"] },
    { filter: ["category"], sort: [] },
  ],
};

const source = createServerSource(
  STOREFRONT_GRID_DEF,
  createSqlSource(STOREFRONT_SQL_DEF, executeReaderSql),
);

// A server render has no request to drop, and only a signal that has not aborted lets the source name a timeout query_timeout.
const NEVER = new AbortController().signal;

function decodeStorefrontQuery(params: URLSearchParams): QueryState {
  return decodeQuery(STOREFRONT_GRID_DEF, params);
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
  return source.fetchPage(
    decodeStorefrontQuery(params),
    STOREFRONT_PAGE_SIZE,
    signal,
  );
}

export async function listStorefrontFacets(
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<FacetCount[]> {
  return source.fetchFacets(decodeStorefrontQuery(params), signal);
}
