import "server-only";

import {
  CSV_TYPE,
  decodeQuery,
  encodeCsv,
  getField,
  isProblem,
  listExportFields,
  listGridCapabilities,
  SourceError,
  validateUserQuery,
} from "@kikstart/filter-grid";
import { PAGE_LIMIT_MAX } from "@/lib/grid-query";
import { createSqlSource, type SqlExecutor } from "@/lib/grid-sql";

import { answerGridProblem } from "@/lib/grid-route";

import { ORDERS_SERVER_DEF } from "./orders-server-def";

export const ORDERS_EXPORT_LIMIT = PAGE_LIMIT_MAX;

async function exportOrdersCsv(
  params: URLSearchParams,
  execute: SqlExecutor,
  signal: AbortSignal,
): Promise<string> {
  const query = decodeQuery(ORDERS_SERVER_DEF, params);
  const problem = validateUserQuery(
    ORDERS_SERVER_DEF,
    listGridCapabilities(ORDERS_SERVER_DEF),
    query,
  );
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  const columns = (params.get("columns") ?? "").split(",").filter(Boolean);
  const stray = columns.find((key) => !getField(ORDERS_SERVER_DEF, key));
  if (stray !== undefined || columns.length === 0) {
    throw new SourceError("unknown_field", { field: stray ?? "columns" });
  }
  const fields = listExportFields(ORDERS_SERVER_DEF, columns);
  const page = await createSqlSource(ORDERS_SERVER_DEF, execute).rows(
    { ...query, cursor: null, limit: ORDERS_EXPORT_LIMIT },
    signal,
  );
  if (isProblem(page)) {
    throw new SourceError(page.code, page.params);
  }
  if (page.nextCursor !== null) {
    throw new SourceError("export_too_large", { limit: ORDERS_EXPORT_LIMIT });
  }
  return encodeCsv(fields, page.rows);
}

export async function answerOrdersExport(
  request: Request,
  execute: SqlExecutor,
): Promise<Response> {
  try {
    const text = await exportOrdersCsv(
      new URL(request.url).searchParams,
      execute,
      request.signal,
    );
    return new Response(text, { headers: { "content-type": CSV_TYPE } });
  } catch (error) {
    return answerGridProblem(error);
  }
}
