import { isPeriodKey } from "./periods.ts";
import {
  isDefaultSort,
  type BaseGridDef,
  type SortDirection,
  type Sort,
} from "./grid-def.ts";
import { getFilterValueType, isFilterOp, type FilterOp } from "./operators.ts";
import { type Filter, type QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";

const FILTER_PREFIX = "f.";
const BLANK_TOKEN = "_empty";
const MATCH_PARAM = "match";
const GROUP_PARAM = "group";
const SEARCH_PARAM = "q";
const SORT_PARAM = "sort";
const CURSOR_PARAM = "cursor";
const SORT_SEPARATOR = ",";
const PAIR_SEPARATOR = "..";
const OPEN_MARK = "<";

export interface QueryKey {
  name: string;
  repeated: boolean;
}

function filterKey(field: string, op: FilterOp): string {
  return `${FILTER_PREFIX}${field}.${op}`;
}

export function listQueryKeys(
  capabilities: DataSourceCapabilities,
): QueryKey[] {
  const repeated = Object.entries(capabilities.filterOps).flatMap(
    ([field, ops]) => ops.map((op) => filterKey(field, op)),
  );
  const combine = capabilities.combineOr ? [MATCH_PARAM] : [];
  const group = capabilities.groupFields.length > 0 ? [GROUP_PARAM] : [];
  return [
    ...repeated.map((name) => ({ name, repeated: true })),
    ...[...combine, ...group, SEARCH_PARAM, SORT_PARAM, CURSOR_PARAM].map(
      (name) => ({ name, repeated: false }),
    ),
  ];
}

function listEncodedValues(filter: Filter): string[] {
  if ("values" in filter) {
    return filter.values.map((value) => value ?? BLANK_TOKEN);
  }
  if ("value" in filter) {
    return [filter.value];
  }
  if ("min" in filter) {
    const open = filter.maxOpen && filter.max !== null ? OPEN_MARK : "";
    return [`${filter.min ?? ""}${PAIR_SEPARATOR}${open}${filter.max ?? ""}`];
  }
  if ("period" in filter) {
    return [filter.period];
  }
  return [""];
}

export function encodeQuery(
  def: BaseGridDef,
  query: QueryState,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const filter of query.filters) {
    for (const value of listEncodedValues(filter)) {
      params.append(filterKey(filter.field, filter.op), value);
    }
  }
  if (query.combine === "or") {
    params.set(MATCH_PARAM, "any");
  }
  if (query.search !== null) {
    params.set(SEARCH_PARAM, query.search);
  }
  if (!isDefaultSort(def, query.sort)) {
    params.set(
      SORT_PARAM,
      query.sort
        .map((sort) => `${sort.field}.${sort.direction}`)
        .join(SORT_SEPARATOR),
    );
  }
  if (query.group.length > 0) {
    params.set(GROUP_PARAM, query.group.join(SORT_SEPARATOR));
  }
  if (query.cursor !== null) {
    params.set(CURSOR_PARAM, query.cursor);
  }
  return params;
}

function decodeGroup(raw: string | null): string[] {
  if (raw === null) {
    return [];
  }
  return raw.split(SORT_SEPARATOR).filter((key) => key.length > 0);
}

function decodeSortKey(raw: string): Sort {
  const at = raw.lastIndexOf(".");
  const direction: SortDirection = raw.slice(at + 1) === "asc" ? "asc" : "desc";
  return { field: at < 0 ? raw : raw.slice(0, at), direction };
}

function decodeSorts(def: BaseGridDef, raw: string | null): Sort[] {
  const keys = (raw ?? "").split(SORT_SEPARATOR).filter(Boolean);
  return keys.length > 0 ? keys.map(decodeSortKey) : def.defaultSort;
}

interface FilterKey {
  field: string;
  op: FilterOp;
}

function readFilterKey(name: string): FilterKey | null {
  if (!name.startsWith(FILTER_PREFIX)) {
    return null;
  }
  const rest = name.slice(FILTER_PREFIX.length);
  const at = rest.indexOf(".");
  const op = rest.slice(at + 1);
  if (at <= 0 || !isFilterOp(op)) {
    return null;
  }
  return { field: rest.slice(0, at), op };
}

interface Pair {
  min: string | null;
  max: string | null;
  maxOpen: boolean;
}

// Either end may be left empty, so "100.." is from 100 up, and "1..<5" leaves 5 out, as a period's literal bound does; an empty pair is no filter.
function decodePair(raw: string): Pair | null {
  const at = raw.indexOf(PAIR_SEPARATOR);
  if (at < 0) {
    return null;
  }
  const min = raw.slice(0, at) || null;
  const rest = raw.slice(at + PAIR_SEPARATOR.length);
  const maxOpen = rest.startsWith(OPEN_MARK);
  const max = (maxOpen ? rest.slice(OPEN_MARK.length) : rest) || null;
  if (min === null && max === null) {
    return null;
  }
  return { min, max, maxOpen: maxOpen && max !== null };
}

function decodeFilter({ field, op }: FilterKey, raw: string): Filter | null {
  switch (getFilterValueType(op)) {
    case "value":
      return raw ? ({ field, op, value: raw } as Filter) : null;
    case "between": {
      const pair = decodePair(raw);
      if (!pair) {
        return null;
      }
      const { min, max, maxOpen } = pair;
      return (
        maxOpen ? { field, op, min, max, maxOpen } : { field, op, min, max }
      ) as Filter;
    }
    case "period":
      return isPeriodKey(raw) ? { field, op: "in_period", period: raw } : null;
    case "blank":
      return { field, op } as Filter;
    case "list":
      return {
        field,
        op,
        values: [raw === BLANK_TOKEN ? null : raw],
      } as Filter;
  }
}

function addFilter(filters: Filter[], filter: Filter): void {
  const list = "values" in filter;
  const known = filters.find(
    (item) => item.field === filter.field && item.op === filter.op,
  );
  if (list && known && "values" in known) {
    const [value] = filter.values;
    if (!known.values.includes(value)) {
      known.values.push(value);
    }
    return;
  }
  if (!list && known && getFilterValueType(filter.op) === "blank") {
    return;
  }
  filters.push(filter);
}

export function decodeQuery(
  def: BaseGridDef,
  params: URLSearchParams,
): QueryState {
  const filters: Filter[] = [];
  const seen = new Set<string>();
  for (const [name, value] of params) {
    const pair = `${name}\u0000${value}`;
    const key = readFilterKey(name);
    if (seen.has(pair) || !key) {
      continue;
    }
    seen.add(pair);
    const filter = decodeFilter(key, value);
    if (filter) {
      addFilter(filters, filter);
    }
  }
  return {
    filters,
    combine: params.get(MATCH_PARAM) === "any" ? "or" : "and",
    search: params.get(SEARCH_PARAM),
    sort: decodeSorts(def, params.get(SORT_PARAM)),
    group: decodeGroup(params.get(GROUP_PARAM)),
    cursor: params.get(CURSOR_PARAM),
  };
}
