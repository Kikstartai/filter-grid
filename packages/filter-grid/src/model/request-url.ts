import type { LanesRequest, OptionSearch, RowsRequest } from "./data-source.ts";
import type { BaseGridDef, Sort } from "./grid-def.ts";
import { getFilterValueType, isFilterOp } from "./operators.ts";
import { validateRead } from "./paging.ts";
import { SourceError } from "./problems.ts";
import type { Filter, QueryState } from "./query-state.ts";

const REQUEST_PARAM = "request";

export interface OptionsRequest {
  field: string;
  search: OptionSearch;
}

type Json = Record<string, unknown>;

function refuse(): never {
  throw new SourceError("invalid_query", {});
}

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : refuse();
}

function readNullableString(value: unknown): string | null {
  return value === null ? null : readString(value);
}

function readStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(readString) : refuse();
}

function readFlag(json: Json, key: string): { [key: string]: boolean } {
  if (json[key] === undefined) {
    return {};
  }
  return typeof json[key] === "boolean" ? { [key]: json[key] } : refuse();
}

function readLimit(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : refuse();
}

function readFilter(value: unknown): Filter {
  if (!isRecord(value) || typeof value.op !== "string") {
    return refuse();
  }
  const field = readString(value.field);
  const { op } = value;
  if (!isFilterOp(op)) {
    throw new SourceError("invalid_op", { field, op });
  }
  switch (getFilterValueType(op)) {
    case "value":
      return { field, op, value: readString(value.value) } as Filter;
    case "between":
      if (value.maxOpen !== undefined && value.maxOpen !== true) {
        return refuse();
      }
      return {
        field,
        op,
        min: readNullableString(value.min),
        max: readNullableString(value.max),
        ...(value.maxOpen === true ? { maxOpen: true } : {}),
      } as Filter;
    case "period":
      return { field, op, period: readString(value.period) } as Filter;
    case "list":
      return Array.isArray(value.values)
        ? ({
            field,
            op,
            values: value.values.map(readNullableString),
          } as Filter)
        : refuse();
    case "blank":
      return { field, op } as Filter;
  }
}

function readSort(value: unknown): Sort {
  if (
    !isRecord(value) ||
    (value.direction !== "asc" && value.direction !== "desc")
  ) {
    return refuse();
  }
  return { field: readString(value.field), direction: value.direction };
}

// A request holds what the grid built, scope and group filters included, so it is held to what a source can read, not to the user's caps.
function readQuery(def: BaseGridDef, json: Json): QueryState {
  if (
    !Array.isArray(json.filters) ||
    !Array.isArray(json.sort) ||
    (json.combine !== "and" && json.combine !== "or")
  ) {
    return refuse();
  }
  const query: QueryState = {
    filters: json.filters.map(readFilter),
    combine: json.combine,
    search: readNullableString(json.search),
    sort: json.sort.map(readSort),
    group: readStrings(json.group),
    cursor: readNullableString(json.cursor),
  };
  const problem = validateRead(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return query;
}

function readJson(params: URLSearchParams): Json {
  try {
    const json: unknown = JSON.parse(params.get(REQUEST_PARAM) ?? "");
    return isRecord(json) ? json : refuse();
  } catch {
    return refuse();
  }
}

function writeJson(request: object): URLSearchParams {
  return new URLSearchParams({ [REQUEST_PARAM]: JSON.stringify(request) });
}

export function writeRowsRequestToUrl(request: RowsRequest): URLSearchParams {
  return writeJson(request);
}

export function readRowsRequestFromUrl(
  def: BaseGridDef,
  params: URLSearchParams,
): RowsRequest {
  const json = readJson(params);
  return {
    ...readQuery(def, json),
    limit: readLimit(json.limit),
    ...readFlag(json, "includeCount"),
    ...readFlag(json, "includeTotals"),
  };
}

export function writeLanesRequestToUrl(request: LanesRequest): URLSearchParams {
  return writeJson(request);
}

export function readLanesRequestFromUrl(
  def: BaseGridDef,
  params: URLSearchParams,
): LanesRequest {
  const json = readJson(params);
  return {
    ...readQuery(def, json),
    lanes: readStrings(json.lanes),
    limit: readLimit(json.limit),
    ...readFlag(json, "includeCounts"),
    ...readFlag(json, "includeTransitions"),
  };
}

export function writeOptionsRequestToUrl(
  request: OptionsRequest,
): URLSearchParams {
  return writeJson(request);
}

export function readOptionsRequestFromUrl(
  params: URLSearchParams,
): OptionsRequest {
  const json = readJson(params);
  const search = isRecord(json.search) ? json.search : refuse();
  return {
    field: readString(json.field),
    search: {
      ...(search.query === undefined
        ? {}
        : { query: readString(search.query) }),
      ...(search.values === undefined
        ? {}
        : { values: readStrings(search.values) }),
    },
  };
}
