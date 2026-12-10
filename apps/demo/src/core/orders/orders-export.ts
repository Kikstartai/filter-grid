import {
  CSV_BOM,
  CSV_TYPE,
  encodeQuery,
  isProblem,
  saveTextFile,
  type ExportInput,
  type Problem,
} from "@kikstart/filter-grid";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

export const ORDERS_EXPORT_ROUTE = "/api/orders/export";

export async function exportOrders(
  { columns, fileName, ...query }: ExportInput,
  signal: AbortSignal,
): Promise<void | Problem> {
  const params = encodeQuery(ORDERS_GRID_DEF, query);
  params.set("columns", columns.join(","));
  const response = await fetch(`${ORDERS_EXPORT_ROUTE}?${params}`, { signal });
  const type = response.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body: unknown = await response.json();
    return isProblem(body) ? body : { code: "request_failed", params: {} };
  }
  if (!response.ok || !type.startsWith("text/csv")) {
    return { code: "request_failed", params: {} };
  }
  // Reading the body as text drops its byte order mark, which a spreadsheet needs to read the file as UTF-8.
  saveTextFile(fileName, CSV_TYPE, `${CSV_BOM}${await response.text()}`);
}
