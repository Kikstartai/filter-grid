import type { LanesRequest, OptionSearch, RowsRequest } from "./data-source.ts";
import { getField, type BaseGridDef } from "./grid-def.ts";
import { listFilterDefOps, listGridFilters } from "./grid-filters.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { SourceError } from "./problems.ts";
import { validateRead } from "./paging.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import { DEFAULT_PAGE_SIZE } from "./row-store.ts";

const LIMIT_PARAM = "limit";
const COUNT_PARAM = "count";
const TOTALS_PARAM = "totals";
const LANE_PARAM = "lane";
const TRANSITIONS_PARAM = "transitions";
const FIELD_PARAM = "field";
const QUERY_PARAM = "q";
const VALUE_COUNT_PARAM = "values";
const VALUE_PARAM = "value";

export interface OptionsRequest {
  field: string;
  search: OptionSearch;
}

function readFlag(params: URLSearchParams, name: string): boolean {
  return params.get(name) === "1";
}

function writeFlag(params: URLSearchParams, name: string, on?: boolean) {
  if (on) {
    params.set(name, "1");
  }
}

// A request holds what the grid built, scope and group filters included, so it is held to what a source can read, not to the user's caps.
function readRequestQuery(
  def: BaseGridDef,
  params: URLSearchParams,
): QueryState {
  const query = decodeQuery(def, params);
  const problem = validateRead(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  if (!query.filters.every((filter) => isOfferedFilter(def, filter))) {
    throw new SourceError("invalid_query", {});
  }
  return query;
}

// A period or a day reaches a source as the between the browser resolved it to, and a group's filter names a group field.
function isOfferedFilter(def: BaseGridDef, filter: Filter): boolean {
  const offered = listGridFilters(def).find(
    ({ field }) => field === filter.field,
  );
  const field = getField(def, filter.field);
  if (offered && field) {
    return (
      filter.op === "between" ||
      listFilterDefOps(field, offered).includes(filter.op)
    );
  }
  return (def.groups ?? []).includes(filter.field);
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
    ...readRequestQuery(def, params),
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
    ...readRequestQuery(def, params),
    lanes: params.getAll(LANE_PARAM),
    limit: readLimit(params),
    includeCounts: readFlag(params, COUNT_PARAM),
    includeTransitions: readFlag(params, TRANSITIONS_PARAM),
  };
}

// The values asked for are listed under one name each; an empty list is still a list, so its presence is said apart.
export function writeOptionsRequestToUrl({
  field,
  search,
}: OptionsRequest): URLSearchParams {
  const params = new URLSearchParams({ [FIELD_PARAM]: field });
  if (search.query !== undefined) {
    params.set(QUERY_PARAM, search.query);
  }
  if (search.values !== undefined) {
    params.set(VALUE_COUNT_PARAM, String(search.values.length));
    for (const value of search.values) {
      params.append(VALUE_PARAM, value);
    }
  }
  return params;
}

export function readOptionsRequestFromUrl(
  params: URLSearchParams,
): OptionsRequest {
  const query = params.get(QUERY_PARAM);
  return {
    field: params.get(FIELD_PARAM) ?? "",
    search: {
      ...(query === null ? {} : { query }),
      ...(params.has(VALUE_COUNT_PARAM)
        ? { values: params.getAll(VALUE_PARAM) }
        : {}),
    },
  };
}
