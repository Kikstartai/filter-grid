import { listGridCapabilities } from "./capabilities.ts";
import type { RowsRequest } from "./data-source.ts";
import type { BaseGridDef } from "./grid-def.ts";
import { SourceError } from "./problems.ts";
import { validateUserQuery } from "./query-actions.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import { DEFAULT_PAGE_SIZE } from "./row-store.ts";

const LIMIT_PARAM = "limit";
const COUNT_PARAM = "count";
const TOTALS_PARAM = "totals";

export function writeRowsRequestToUrl(
  def: BaseGridDef,
  { limit, includeCount, includeTotals, ...query }: RowsRequest,
): URLSearchParams {
  const params = encodeQuery(def, query);
  params.set(LIMIT_PARAM, String(limit));
  if (includeCount) {
    params.set(COUNT_PARAM, "1");
  }
  if (includeTotals) {
    params.set(TOTALS_PARAM, "1");
  }
  return params;
}

export function readRowsRequestFromUrl(
  def: BaseGridDef,
  params: URLSearchParams,
): RowsRequest {
  const query = decodeQuery(def, params);
  const problem = validateUserQuery(def, listGridCapabilities(def), query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return {
    ...query,
    limit: Number(params.get(LIMIT_PARAM) ?? DEFAULT_PAGE_SIZE),
    includeCount: params.get(COUNT_PARAM) === "1",
    includeTotals: params.get(TOTALS_PARAM) === "1",
  };
}
