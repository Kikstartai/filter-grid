import type { DataSource } from "./data-source.ts";
import { mapSourceQueries } from "./source-queries.ts";
import type { BaseGridDef } from "./grid-def.ts";
import {
  hasLiteralFilter,
  rewriteFilters,
  withLiteralCapabilities,
} from "./literal-filters.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { getZoneDay, resolveTimeZone } from "./time-zone.ts";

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

function keepQuery(query: QueryState): QueryState {
  return query;
}

export function withLiteralFilters(
  def: BaseGridDef,
  source: DataSource,
  timeZone?: string,
): DataSource {
  const mapped = mapSourceQueries(source, {
    fetch: createResolver(def, resolveTimeZone(timeZone)),
    check: keepQuery,
  });
  return {
    ...mapped,
    capabilities: withLiteralCapabilities(def, source.capabilities),
  };
}
