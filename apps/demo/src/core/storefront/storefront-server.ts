import "server-only";

import {
  createServerSource,
  decodeQuery,
  normalizeQuery,
  toLiteralQuery,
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

const source = createServerSource(
  STOREFRONT_GRID_DEF,
  createSqlSource(STOREFRONT_SQL_DEF, executeReaderSql),
);

// The reader pool's statement timeout bounds every read, and only a signal that never aborts lets the source name a timeout query_timeout.
const NEVER = new AbortController().signal;

export function decodeStorefrontQuery(params: URLSearchParams): QueryState {
  return decodeQuery(STOREFRONT_GRID_DEF, params);
}

export function validateStorefrontQuery(query: QueryState): Problem | null {
  if (!source.capabilities.allows(query)) {
    return { code: "invalid_query", params: {} };
  }
  return validateQueryValues(
    STOREFRONT_GRID_DEF,
    toLiteralQuery(STOREFRONT_GRID_DEF, query, null),
  );
}

function normalizeStorefrontQuery(query: QueryState): QueryState {
  return normalizeQuery(STOREFRONT_GRID_DEF, source.capabilities, query);
}

export async function readStorefrontPage(
  query: QueryState,
): Promise<PageResult> {
  return source.fetchPage(
    normalizeStorefrontQuery(query),
    STOREFRONT_PAGE_SIZE,
    NEVER,
  );
}

export async function listStorefrontFacets(
  query: QueryState,
): Promise<FacetCount[]> {
  return source.fetchFacets(normalizeStorefrontQuery(query), NEVER);
}
