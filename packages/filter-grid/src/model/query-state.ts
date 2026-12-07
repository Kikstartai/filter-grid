import type { DatePreset } from "./date-presets.ts";
import type { Sort } from "./grid-def.ts";
import {
  getFilterValueType,
  type BlankOp,
  type ListOp,
  type BetweenOp,
  type PeriodOp,
  type ValueOp,
} from "./operators.ts";

// One value compared with the field.
export interface ValueFilter {
  field: string;
  op: ValueOp;
  value: string;
}

// Two bounds, both included; either may be left open, but not both. Only the browser's rewrite of a day into instants sets maxOpen, so the upper bound is excluded.
export interface BetweenFilter {
  field: string;
  op: BetweenOp;
  min: string | null;
  max: string | null;
  maxOpen?: true;
}

// A named date period, resolved in the browser.
export interface PeriodFilter {
  field: string;
  op: PeriodOp;
  preset: DatePreset;
}

// A set of values; null stands for blank.
export interface ListFilter {
  field: string;
  op: ListOp;
  values: (string | null)[];
}

// Whether the field holds a value.
export interface BlankFilter {
  field: string;
  op: BlankOp;
}

export type Filter =
  | ValueFilter
  | BetweenFilter
  | PeriodFilter
  | ListFilter
  | BlankFilter;

export type Combinator = "and" | "or";

export interface QueryState {
  filters: Filter[];
  combine: Combinator;
  search: string | null;
  sort: Sort[];
  group: string[];
  cursor: string | null;
}

export const TEXT_MAX_LENGTH = 80;
export const FILTER_MAX = 20;
export const SORT_MAX = 3;
export const GROUP_MAX = 3;

export function listFieldFilters(query: QueryState, key: string): Filter[] {
  return query.filters.filter((filter) => filter.field === key);
}

export function getFieldFilter(query: QueryState, key: string): Filter | null {
  return listFieldFilters(query, key)[0] ?? null;
}

export function hasFilters(query: QueryState): boolean {
  return query.filters.length > 0 || query.combine === "or";
}

export function listFilteredFields(query: QueryState): string[] {
  return [...new Set(query.filters.map((filter) => filter.field))];
}

export function isListFilter(filter: Filter): filter is ListFilter {
  return getFilterValueType(filter.op) === "list";
}
