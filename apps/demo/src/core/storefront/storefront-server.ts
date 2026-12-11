import "server-only";

import {
  decodeQuery,
  listGridCapabilities,
  normalizeQuery,
  toWireRows,
  type GridRow,
  type PageResult,
  type RowsAnswer,
} from "@kikstart/filter-grid";
import { sqlRows } from "@/lib/grid-sql";

import { executeReaderSql } from "@/lib/pg-executor";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

const STOREFRONT_CAPABILITIES = listGridCapabilities(STOREFRONT_GRID_DEF);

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
    await sqlRows(executeReaderSql, "catalog_products", STOREFRONT_GRID_DEF, {
      ...query,
      limit: STOREFRONT_PAGE_SIZE,
    }),
  );
}
