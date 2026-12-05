import "server-only";

import {
  createServerSource,
  decodeQuery,
  normalizeQuery,
  validateQueryValues,
  type FacetCount,
  type PageQuery,
  type PageResult,
  type Problem,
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

const STOREFRONT_TIMEOUT_MS = 10_000;

const functions = createSqlSource(STOREFRONT_SQL_DEF, executeReaderSql);
const source = createServerSource(STOREFRONT_GRID_DEF, functions);

export async function readStorefrontPage(
  queryString: string,
): Promise<PageResult> {
  const query = normalizeQuery(
    STOREFRONT_GRID_DEF,
    source.capabilities,
    decodeQuery(STOREFRONT_GRID_DEF, new URLSearchParams(queryString)),
  );
  return source.fetchPage(
    query,
    STOREFRONT_PAGE_SIZE,
    AbortSignal.timeout(STOREFRONT_TIMEOUT_MS),
  );
}

export async function listStorefrontRows(
  query: PageQuery,
): Promise<PageResult | Problem> {
  const problem = validateQueryValues(STOREFRONT_GRID_DEF, query);
  if (problem) {
    return problem;
  }
  return functions.rows(
    { ...query, limit: Math.min(query.limit, STOREFRONT_PAGE_SIZE) },
    AbortSignal.timeout(STOREFRONT_TIMEOUT_MS),
  );
}

export async function listStorefrontFacetCounts(
  query: QueryState,
): Promise<FacetCount[] | Problem> {
  const problem = validateQueryValues(STOREFRONT_GRID_DEF, query);
  if (problem) {
    return problem;
  }
  if (!functions.facets) {
    return [];
  }
  return functions.facets(query, AbortSignal.timeout(STOREFRONT_TIMEOUT_MS));
}
