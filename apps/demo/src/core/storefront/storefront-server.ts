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
    AbortSignal.timeout(10_000),
  );
}
