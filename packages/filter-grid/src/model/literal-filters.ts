import {
  listGridCapabilities,
  type DataSourceCapabilities,
} from "./capabilities.ts";
import { mapSourceQueries, type DataSource } from "./data-source.ts";
import { resolvePresetDays } from "./date-presets.ts";
import { expandNoneOf } from "./filter-values.ts";
import { getField, type BaseFieldDef, type BaseGridDef } from "./grid-def.ts";
import {
  FILTER_OPS,
  isLiteralOp,
  listFieldOps,
  type FilterOp,
} from "./operators.ts";
import type {
  BetweenFilter,
  Filter,
  PeriodFilter,
  QueryState,
} from "./query-state.ts";
import {
  addDays,
  getZoneDay,
  isDay,
  resolveTimeZone,
  toZoneStart,
  toZoneTime,
} from "./time-zone.ts";
import { isWallTime, readWallTime } from "./instant.ts";

const REFERENCE_DAY = new Date(Date.UTC(2000, 0, 1));
const REFERENCE_ZONE = "UTC";

interface DayEdges {
  start: (day: string) => string;
  next: (day: string) => string;
  wall: (text: string) => string;
}

function createDayEdges(timeZone: string): DayEdges {
  return {
    start: (day) => toZoneStart(day, timeZone),
    next: (day) => toZoneStart(addDays(day, 1), timeZone),
    wall: (text) => {
      const wall = readWallTime(text);
      return wall ? toZoneTime(wall.day, wall.time, timeZone) : text;
    },
  };
}

// A wall time with no offset is a time in the grid's zone, so it is given that zone's offset before any source reads it.
function resolveWallTimes(filter: Filter, edges: DayEdges): Filter {
  if ("value" in filter) {
    return { ...filter, value: edges.wall(filter.value) };
  }
  if ("min" in filter) {
    return {
      ...filter,
      min: filter.min === null ? null : edges.wall(filter.min),
      max: filter.max === null ? null : edges.wall(filter.max),
    };
  }
  return filter;
}

// A day on a datetime field is that calendar day in the grid's time zone, sent as the instant it starts and the instant the next one starts, the second excluded.
function resolveDayFilter(filter: Filter, edges: DayEdges): Filter {
  const { field } = filter;
  if ("value" in filter && isDay(filter.value)) {
    const { value } = filter;
    switch (filter.op) {
      case "eq":
      case "neq":
        return {
          field,
          op: filter.op === "eq" ? "between" : "not_between",
          min: edges.start(value),
          max: edges.next(value),
          maxOpen: true,
        };
      case "gt":
        return { field, op: "gte", value: edges.next(value) };
      case "gte":
        return { field, op: "gte", value: edges.start(value) };
      case "lt":
        return { field, op: "lt", value: edges.start(value) };
      case "lte":
        return { field, op: "lt", value: edges.next(value) };
      default:
        return filter;
    }
  }
  if (!("min" in filter)) {
    return filter;
  }
  const { min, max } = filter;
  const dayMax = max !== null && isDay(max);
  return {
    field,
    op: filter.op,
    min: min !== null && isDay(min) ? edges.start(min) : min,
    max: dayMax ? edges.next(max) : max,
    ...(dayMax || filter.maxOpen ? { maxOpen: true as const } : {}),
  };
}

function resolvePeriodFilter(
  field: BaseFieldDef,
  filter: PeriodFilter,
  today: string,
  edges: DayEdges,
): BetweenFilter {
  const { first, last } = resolvePresetDays(filter.preset, today);
  if (field.type === "date") {
    return { field: filter.field, op: "between", min: first, max: last };
  }
  return {
    field: filter.field,
    op: "between",
    min: edges.start(first),
    max: edges.next(last),
    maxOpen: true,
  };
}

function isDayOfInstants(field: BaseFieldDef, filter: Filter): boolean {
  if (field.type !== "datetime") {
    return false;
  }
  const isLocal = (text: string) => isDay(text) || isWallTime(text);
  if ("value" in filter) {
    return isLocal(filter.value);
  }
  return (
    "min" in filter &&
    [filter.min, filter.max].some((bound) => bound !== null && isLocal(bound))
  );
}

function needsRewrite(field: BaseFieldDef, filter: Filter): boolean {
  return isLiteralOp(field, filter.op) || isDayOfInstants(field, filter);
}

function resolveFilter(
  field: BaseFieldDef,
  filter: Filter,
  today: string,
  edges: DayEdges,
): Filter {
  if (filter.op === "none_of") {
    return expandNoneOf(field, filter);
  }
  if (filter.op === "in_period") {
    return resolvePeriodFilter(field, filter, today, edges);
  }
  return resolveDayFilter(resolveWallTimes(filter, edges), edges);
}

function hasLiteralFilter(def: BaseGridDef, query: QueryState): boolean {
  return query.filters.some((filter) => {
    const field = getField(def, filter.field);
    return field !== null && needsRewrite(field, filter);
  });
}

function rewriteFilters(
  def: BaseGridDef,
  query: QueryState,
  now: Date,
  timeZone: string,
): QueryState {
  const today = getZoneDay(now, timeZone);
  const edges = createDayEdges(timeZone);
  return {
    ...query,
    filters: query.filters.map((filter) => {
      const field = getField(def, filter.field);
      return field && needsRewrite(field, filter)
        ? resolveFilter(field, filter, today, edges)
        : filter;
    }),
  };
}

function resolveFilters(
  def: BaseGridDef,
  query: QueryState,
  now: Date,
  timeZone: string,
): QueryState {
  if (!hasLiteralFilter(def, query)) {
    return query;
  }
  return rewriteFilters(def, query, now, timeZone);
}

// Without a clock a period is resolved against a fixed day in UTC: what is checked is the filter's shape, not which instants it holds.
export function toLiteralQuery(
  def: BaseGridDef,
  query: QueryState,
  now: Date | null,
  timeZone = REFERENCE_ZONE,
): QueryState {
  return now === null
    ? resolveFilters(def, query, REFERENCE_DAY, REFERENCE_ZONE)
    : resolveFilters(def, query, now, timeZone);
}

interface Resolved {
  filters: Filter[];
  day: string;
  query: QueryState;
}

function createResolver(
  def: BaseGridDef,
  timeZone: string,
): (query: QueryState) => QueryState {
  let last: Resolved | null = null;
  return (query) => {
    const seen = last !== null && last.filters === query.filters;
    if (!seen && !hasLiteralFilter(def, query)) {
      return query;
    }
    const at = new Date();
    const day = getZoneDay(at, timeZone);
    if (last === null || !seen || last.day !== day) {
      last = {
        filters: query.filters,
        day,
        query: rewriteFilters(def, query, at, timeZone),
      };
    }
    const { filters } = last.query;
    return filters === query.filters ? query : { ...query, filters };
  };
}

function listLiteralOps(
  def: BaseGridDef,
  key: string,
  ops: FilterOp[],
): FilterOp[] {
  const field = getField(def, key);
  if (!field) {
    return ops;
  }
  const added = listFieldOps(field).filter((op) => {
    if (!isLiteralOp(field, op)) {
      return false;
    }
    return ops.includes(op === "in_period" ? "between" : "in");
  });
  return FILTER_OPS.filter((op) => ops.includes(op) || added.includes(op));
}

function withLiteralOps(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
): DataSourceCapabilities {
  return {
    ...capabilities,
    filterOps: Object.fromEntries(
      Object.entries(capabilities.filterOps).map(([key, ops]) => [
        key,
        listLiteralOps(def, key, ops),
      ]),
    ),
  };
}

// What a user may ask of the grid the def alone describes: its own capabilities, with the operators the browser resolves before a source sees them.
export function listUserCapabilities(def: BaseGridDef): DataSourceCapabilities {
  const capabilities = listGridCapabilities(def);
  return withLiteralOps(def, {
    ...capabilities,
    allows: (query) => capabilities.allows(toLiteralQuery(def, query, null)),
  });
}

export function withLiteralFilters(
  def: BaseGridDef,
  source: DataSource,
  timeZone?: string,
): DataSource {
  const mapped = mapSourceQueries(source, {
    fetch: createResolver(def, resolveTimeZone(timeZone)),
    check: (query) => toLiteralQuery(def, query, null),
  });
  return { ...mapped, capabilities: withLiteralOps(def, mapped.capabilities) };
}
