import { getField, type BaseFieldDef, type BaseGridDef } from "./grid-def.ts";
import { SourceError } from "./problems.ts";
import type { Filter, QueryState } from "./query-state.ts";

export interface LaneRequest {
  lane: BaseFieldDef;
  lanes: string[];
  query: QueryState;
  laneFilter: Filter;
}

// The lanes asked for take the place of the query's own filter on the lane field and are ANDed with the rest, so one request answers every lane under the query's other filters, Match any among them included.
export function normalizeLaneRequest(
  def: BaseGridDef,
  query: QueryState,
  lanes: string[],
): LaneRequest {
  const lane =
    def.laneField === undefined ? null : getField(def, def.laneField);
  if (!lane) {
    throw new SourceError("unsupported", { feature: "getLanes" });
  }
  const asked = [...new Set(lanes)];
  return {
    lane,
    lanes: asked,
    query: {
      ...query,
      group: [],
      cursor: null,
      filters: query.filters.filter((filter) => filter.field !== lane.key),
    },
    laneFilter: { field: lane.key, op: "in", values: asked },
  };
}
