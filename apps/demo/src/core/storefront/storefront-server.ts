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

// The reader pool's statement timeout bounds every read, and only a signal that never aborts lets the source name a timeout query_timeout.
const NEVER = new AbortController().signal;

function normalizeStorefrontQuery(queryString: string): QueryState {
  return normalizeQuery(
    STOREFRONT_GRID_DEF,
    source.capabilities,
    decodeQuery(STOREFRONT_GRID_DEF, new URLSearchParams(queryString)),
  );
}

export async function readStorefrontPage(
  queryString: string,
): Promise<PageResult> {
  return source.fetchPage(
    normalizeStorefrontQuery(queryString),
    STOREFRONT_PAGE_SIZE,
    NEVER,
  );
}

export async function listStorefrontFacets(
  queryString: string,
): Promise<FacetCount[]> {
  return source.fetchFacets(normalizeStorefrontQuery(queryString), NEVER);
}
