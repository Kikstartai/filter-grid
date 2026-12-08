import {
  listFieldGroupOps,
  listGridCapabilities,
  type DataSourceCapabilities,
} from "./capabilities.ts";
import { getPeriod, listFieldFilterOps } from "./grid-filters.ts";
import { resolvePeriodDays } from "./periods.ts";
import { getField, type BaseFieldDef, type BaseGridDef } from "./grid-def.ts";
import { isLiteralOp, type FilterOp } from "./operators.ts";
import type { Filter, PeriodFilter, QueryState } from "./query-state.ts";
import {
  addDays,
  getZoneDay,
  isDay,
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
      case "gte":
        return { field, op: "gte", value: edges.start(value) };
      case "lte":
        return {
          field,
          op: "between",
          min: null,
          max: edges.next(value),
          maxOpen: true,
        };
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

// A period its filter does not offer stays as it is, and the source refuses it.
function resolvePeriodFilter(
  def: BaseGridDef,
  field: BaseFieldDef,
  filter: PeriodFilter,
  today: string,
  edges: DayEdges,
): Filter {
  const period = getPeriod(def, field.key, filter.period);
  if (!period) {
    return filter;
  }
  const { first, last } = resolvePeriodDays(period, today, def.yearStart);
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
  def: BaseGridDef,
  field: BaseFieldDef,
  filter: Filter,
  today: string,
  edges: DayEdges,
): Filter {
  if (filter.op === "in_period") {
    return resolvePeriodFilter(def, field, filter, today, edges);
  }
  return resolveDayFilter(resolveWallTimes(filter, edges), edges);
}

export function hasLiteralFilter(def: BaseGridDef, query: QueryState): boolean {
  return query.filters.some((filter) => {
    const field = getField(def, filter.field);
    return field !== null && needsRewrite(field, filter);
  });
}

export function rewriteFilters(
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
        ? resolveFilter(def, field, filter, today, edges)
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

// A filter offers its def's operators in the def's order, each one the source answers, a period answered as between.
function listLiteralOps(
  def: BaseGridDef,
  key: string,
  ops: FilterOp[],
): FilterOp[] {
  const field = getField(def, key);
  if (!field) {
    return ops;
  }
  return listFieldFilterOps(def, key).filter((op) =>
    ops.includes(isLiteralOp(field, op) ? "between" : op),
  );
}

// A user's filter takes an operator its filter offers, or the one a group of its field opens with.
function isUserFilter(def: BaseGridDef, filter: Filter): boolean {
  const field = getField(def, filter.field);
  return (
    field === null ||
    listFieldFilterOps(def, filter.field).includes(filter.op) ||
    listFieldGroupOps(def, filter.field).includes(filter.op)
  );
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

// What a user may ask of a source: its operators plus the ones the browser resolves, each query checked as the source will see it once resolved.
export function withLiteralCapabilities(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
): DataSourceCapabilities {
  return withLiteralOps(def, {
    ...capabilities,
    allows: (query) =>
      query.filters.every((filter) => isUserFilter(def, filter)) &&
      capabilities.allows(toLiteralQuery(def, query, null)),
  });
}

export function listUserCapabilities(def: BaseGridDef): DataSourceCapabilities {
  return withLiteralCapabilities(def, listGridCapabilities(def));
}
