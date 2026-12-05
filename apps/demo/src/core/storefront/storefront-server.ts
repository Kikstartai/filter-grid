import "server-only";

import {
  createServerSource,
  decodeQuery,
  normalizeQuery,
  SourceError,
  validateQueryValues,
  type FacetCount,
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

const functions = createSqlSource(STOREFRONT_SQL_DEF, executeReaderSql);
const source = createServerSource(STOREFRONT_GRID_DEF, functions);

// The reader pool's statement timeout bounds every read, and only a signal that never aborts lets the source name a timeout query_timeout.
const NEVER = new AbortController().signal;

function decodeStorefrontQuery(queryString: string): QueryState {
  return decodeQuery(STOREFRONT_GRID_DEF, new URLSearchParams(queryString));
}

async function answer<R>(
  read: () => Promise<R | Problem>,
): Promise<R | Problem> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof SourceError) {
      return { code: error.code, params: error.params };
    }
    throw error;
  }
}

export async function readStorefrontPage(
  queryString: string,
): Promise<PageResult> {
  const query = normalizeQuery(
    STOREFRONT_GRID_DEF,
    source.capabilities,
    decodeStorefrontQuery(queryString),
  );
  return source.fetchPage(query, STOREFRONT_PAGE_SIZE, NEVER);
}

export async function readStorefrontRows(
  queryString: string,
): Promise<PageResult | Problem> {
  const query = decodeStorefrontQuery(queryString);
  const problem = validateQueryValues(STOREFRONT_GRID_DEF, query);
  if (problem) {
    return problem;
  }
  return answer(() =>
    functions.rows({ ...query, limit: STOREFRONT_PAGE_SIZE }, NEVER),
  );
}

export async function listStorefrontFacetCounts(
  queryString: string,
): Promise<FacetCount[] | Problem> {
  const query = decodeStorefrontQuery(queryString);
  const problem = validateQueryValues(STOREFRONT_GRID_DEF, query);
  if (problem) {
    return problem;
  }
  const { facets } = functions;
  if (!facets) {
    return [];
  }
  return answer(() => facets(query, NEVER));
}
