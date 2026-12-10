import type { BaseGridDef } from "@kikstart/filter-grid";

export interface GridLookup {
  relation: string;
  value: string;
  label: string;
}

export interface GridLanes {
  relation: string;
  value: string;
}

export interface GridTransitions {
  relation: string;
  from: string;
  to: string;
}

// Where a grid's rows live: its def says which columns sort, filter, group and total; the rest is the table or view and its lookups.
export interface GridPagination {
  grid: BaseGridDef;
  relation: string;
  lookups?: Record<string, GridLookup>;
  lanes?: GridLanes;
  transitions?: GridTransitions;
}
