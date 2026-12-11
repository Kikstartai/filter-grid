import "server-only";

import {
  decodeQuery,
  encodeCsv,
  getField,
  listExportFields,
  listGridCapabilities,
  SourceError,
  validateUserQuery,
  PAGE_LIMIT_MAX,
} from "@kikstart/filter-grid";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { orders } from "@/lib/db/schema";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

export const ORDERS_EXPORT_LIMIT = PAGE_LIMIT_MAX;

export async function exportOrdersCsv(
  params: URLSearchParams,
): Promise<string> {
  const query = decodeQuery(ORDERS_GRID_DEF, params);
  const problem = validateUserQuery(
    ORDERS_GRID_DEF,
    listGridCapabilities(ORDERS_GRID_DEF),
    query,
  );
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  const columns = (params.get("columns") ?? "").split(",").filter(Boolean);
  const stray = columns.find((key) => !getField(ORDERS_GRID_DEF, key));
  if (stray !== undefined || columns.length === 0) {
    throw new SourceError("unknown_field", { field: stray ?? "columns" });
  }
  const fields = listExportFields(ORDERS_GRID_DEF, columns);
  const page = await drizzlePaginate(getReaderDb(), orders, ORDERS_GRID_DEF, {
    ...query,
    group: [],
    cursor: null,
    limit: ORDERS_EXPORT_LIMIT,
  });
  if (!("rows" in page)) {
    throw new Error("the export reads rows, never a group level");
  }
  if (page.nextCursor !== null) {
    throw new SourceError("export_too_large", { limit: ORDERS_EXPORT_LIMIT });
  }
  return encodeCsv(fields, page.rows);
}
