import "server-only";

import {
  createServerSource,
  decodeQuery,
  normalizeQuery,
  type PageResult,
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

export interface StorefrontPage {
  queryString: string;
  page: PageResult;
}

// The server reads the first page with SQL, as the page's own query string asks, so the HTML is the page and the browser continues it through the Data API.
export async function readStorefrontPage(
  queryString: string,
): Promise<StorefrontPage> {
  const query = normalizeQuery(
    STOREFRONT_GRID_DEF,
    source.capabilities,
    decodeQuery(STOREFRONT_GRID_DEF, new URLSearchParams(queryString)),
  );
  const page = await source.fetchPage(
    query,
    STOREFRONT_PAGE_SIZE,
    AbortSignal.timeout(10_000),
  );
  return { queryString, page };
}
