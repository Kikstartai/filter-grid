import type { DatePreset } from "./date-presets.ts";
import { fromDayBound } from "./filter-values.ts";
import {
  getField,
  isDateType,
  isDefaultSort,
  type BaseGridDef,
  type SortState,
} from "./grid-def.ts";
import { formatValue, labelKey } from "./format.ts";
import { isCombineOr } from "./capabilities.ts";
import type { FilterOp } from "./operators.ts";
import type { QueryAction } from "./query-actions.ts";
import {
  listFieldFilters,
  type Filter,
  type QueryState,
} from "./query-state.ts";

export interface ChipValue {
  value: string | null;
  text: string | null;
  clear: QueryAction;
}

export interface FieldChip {
  id: string;
  type: "filter";
  field: string;
  op: FilterOp;
  operands: (string | null)[];
  preset: DatePreset | null;
  values: ChipValue[];
  clear: QueryAction;
}

export interface SearchChip {
  id: string;
  type: "search";
  value: string;
  clear: QueryAction;
}

export interface SortChip {
  id: string;
  type: "sort";
  sort: SortState[];
  clear: QueryAction | null;
}

export interface CombineChip {
  id: string;
  type: "combine";
  clear: QueryAction;
}

export interface GroupChip {
  id: string;
  type: "group";
  field: string;
  clear: QueryAction;
}

export type FilterChip =
  | GroupChip
  | FieldChip
  | CombineChip
  | SearchChip
  | SortChip;

interface ChipFormat {
  def: BaseGridDef;
  labels: Record<string, string>;
  locale: string | undefined;
  currency: string | undefined;
}

function formatOperand(
  format: ChipFormat,
  key: string,
  operand: string,
): string {
  const field = getField(format.def, key);
  if (!field) {
    return operand;
  }
  if (isDateType(field.type)) {
    return fromDayBound(operand);
  }
  return formatValue(field, operand, format.locale, format.currency);
}

function formatChoice(format: ChipFormat, key: string, value: string): string {
  const field = getField(format.def, key);
  const known = format.labels[labelKey(key, value)];
  if (known) {
    return known;
  }
  return field
    ? formatValue(field, value, format.locale, format.currency)
    : value;
}

function listOperands(filter: Filter): (string | null)[] {
  if ("value" in filter) {
    return [filter.value];
  }
  if ("min" in filter) {
    return [filter.min, filter.max];
  }
  return [];
}

function fieldChip(
  format: ChipFormat,
  query: QueryState,
  filter: Filter,
): FieldChip {
  const { field, op } = filter;
  const at = listFieldFilters(query, field).indexOf(filter);
  const id = `filter:${field}:${op}`;
  return {
    id: at === 0 ? id : `${id}:${at}`,
    type: "filter",
    field,
    op,
    operands: listOperands(filter).map((operand) =>
      operand === null ? null : formatOperand(format, field, operand),
    ),
    preset: "preset" in filter ? filter.preset : null,
    values:
      "values" in filter
        ? filter.values.map((value) => ({
            value,
            text: value === null ? null : formatChoice(format, field, value),
            clear: { type: "removeFilterValue", field, at, value },
          }))
        : [],
    clear: { type: "removeFilter", field, at },
  };
}

export function listFilterChips(
  def: BaseGridDef,
  query: QueryState,
  labels: Record<string, string> = {},
  locale?: string,
  currency?: string,
): FilterChip[] {
  const format: ChipFormat = { def, labels, locale, currency };
  const chips: FilterChip[] = query.filters.map((filter) =>
    fieldChip(format, query, filter),
  );
  if (isCombineOr(query)) {
    chips.push({
      id: "combine",
      type: "combine",
      clear: { type: "setCombine", combine: "and" },
    });
  }
  if (query.search !== null) {
    chips.push({
      id: "search",
      type: "search",
      value: query.search,
      clear: { type: "clearSearch" },
    });
  }
  const [lead, second] = query.group;
  if (lead !== undefined) {
    chips.push({
      id: "group",
      type: "group",
      field: lead,
      clear: { type: "setGroup", field: null },
    });
  }
  if (second !== undefined) {
    chips.push({
      id: "subgroup",
      type: "group",
      field: second,
      clear: { type: "setSubgroup", field: null },
    });
  }
  chips.push({
    id: "sort",
    type: "sort",
    sort: query.sort,
    clear: isDefaultSort(def, query.sort) ? null : { type: "resetSort" },
  });
  return chips;
}
