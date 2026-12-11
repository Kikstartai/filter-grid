import { listGridCapabilities } from "./capabilities.ts";
import type { LanesRequest, RowsRequest } from "./data-source.ts";
import type { BaseGridDef } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import { SourceError } from "./problems.ts";
import { validateUserQuery } from "./query-actions.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import { DEFAULT_PAGE_SIZE } from "./row-store.ts";

const LIMIT_PARAM = "limit";
const COUNT_PARAM = "count";
const TOTALS_PARAM = "totals";
const LANE_PARAM = "lane";
const TRANSITIONS_PARAM = "transitions";

function readFlag(params: URLSearchParams, name: string): boolean {
  return params.get(name) === "1";
}

function writeFlag(params: URLSearchParams, name: string, on?: boolean) {
  if (on) {
    params.set(name, "1");
  }
}

function readUserQuery(def: BaseGridDef, params: URLSearchParams): QueryState {
  const query = decodeQuery(def, params);
  const problem = validateUserQuery(def, listGridCapabilities(def), query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return query;
}

function readLimit(params: URLSearchParams): number {
  return Number(params.get(LIMIT_PARAM) ?? DEFAULT_PAGE_SIZE);
}

export function writeRowsRequestToUrl(
  def: BaseGridDef,
  { limit, includeCount, includeTotals, ...query }: RowsRequest,
): URLSearchParams {
  const params = encodeQuery(def, query);
  params.set(LIMIT_PARAM, String(limit));
  writeFlag(params, COUNT_PARAM, includeCount);
  writeFlag(params, TOTALS_PARAM, includeTotals);
  return params;
}

export function readRowsRequestFromUrl(
  def: BaseGridDef,
  params: URLSearchParams,
): RowsRequest {
  return {
    ...readUserQuery(def, params),
    limit: readLimit(params),
    includeCount: readFlag(params, COUNT_PARAM),
    includeTotals: readFlag(params, TOTALS_PARAM),
  };
}

export function writeLanesRequestToUrl(
  def: BaseGridDef,
  { lanes, limit, includeCounts, includeTransitions, ...query }: LanesRequest,
): URLSearchParams {
  const params = encodeQuery(def, query);
  for (const lane of lanes) {
    params.append(LANE_PARAM, lane);
  }
  params.set(LIMIT_PARAM, String(limit));
  writeFlag(params, COUNT_PARAM, includeCounts);
  writeFlag(params, TRANSITIONS_PARAM, includeTransitions);
  return params;
}

export function readLanesRequestFromUrl(
  def: BaseGridDef,
  params: URLSearchParams,
): LanesRequest {
  return {
    ...readUserQuery(def, params),
    lanes: params.getAll(LANE_PARAM),
    limit: readLimit(params),
    includeCounts: readFlag(params, COUNT_PARAM),
    includeTransitions: readFlag(params, TRANSITIONS_PARAM),
  };
}
