import type { FieldOption } from "./grid-def.ts";
import type { FilterOp, FilterType } from "./operators.ts";

export const FILTER_CONTROLS = [
  "text",
  "number",
  "date",
  "select",
  "combobox",
] as const;

export type FilterControl = (typeof FILTER_CONTROLS)[number];

export interface FilterDef {
  name: string;
  type: FilterType;
  label: string;
  control?: FilterControl;
  operator?: FilterOp;
  items?: FieldOption[];
  initialHidden?: boolean;
  initialValues?: string[];
  required?: boolean;
}

export const SORT_TYPES = ["text", "number", "date"] as const;

export type SortType = (typeof SORT_TYPES)[number];

export interface SortDef {
  name: string;
  label: string;
  type: SortType;
}
