import {
  getField,
  isDateType,
  isNumberType,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldOption,
} from "./grid-def.ts";
import {
  getOperatorValue,
  resolveFilterType,
  type FilterOp,
  type FilterType,
} from "./operators.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { listAllowedOps, type DataSourceCapabilities } from "./capabilities.ts";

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

function listSortType(field: BaseFieldDef): SortType {
  if (isDateType(field.type)) {
    return "date";
  }
  return isNumberType(field.type) ? "number" : "text";
}

// Without filter defs of its own, a grid filters each field it marks filterable, in the def's order.
export function listFilterDefs(
  def: BaseGridDef,
  filters: FilterDef[],
): FilterDef[] {
  if (filters.length > 0) {
    return filters.filter((item) => getField(def, item.name) !== null);
  }
  return def.fields
    .filter((field) => field.filterable === true)
    .map((field) => ({
      name: field.key,
      type: resolveFilterType(field),
      label: field.label,
    }));
}

export function listSortDefs(def: BaseGridDef, sorts: SortDef[]): SortDef[] {
  if (sorts.length > 0) {
    return sorts.filter((item) => getField(def, item.name) !== null);
  }
  return def.fields
    .filter((field) => field.sortable === true)
    .map((field) => ({
      name: field.key,
      label: field.label,
      type: listSortType(field),
    }));
}

// The filter def's label and items win over the field's, so one field can read differently in a bar than in its column.
export function resolveFilterField(
  field: BaseFieldDef,
  filter: FilterDef,
): BaseFieldDef {
  return {
    ...field,
    label: filter.label,
    ...(filter.items ? { options: filter.items } : {}),
  };
}

// A fixed operator is the only one the control offers; otherwise every operator the field's filter type takes that the grid allows.
export function listFilterDefOps(
  allowed: FilterOp[],
  filter: FilterDef,
): FilterOp[] {
  if (filter.operator === undefined) {
    return allowed;
  }
  return allowed.includes(filter.operator) ? [filter.operator] : [];
}

// Seed values travel as strings, like the URL's: a list takes them all, a pair its first two, a preset or one value its first.
export function toDefFilter(
  name: string,
  op: FilterOp,
  values: string[],
): Filter | null {
  const [first = null, second = null] = values;
  switch (getOperatorValue(op)) {
    case "list":
      return { field: name, op, values } as Filter;
    case "pair":
      return { field: name, op, min: first, max: second } as Filter;
    case "preset":
      return first === null
        ? null
        : ({ field: name, op, preset: first } as Filter);
    case "one":
      return first === null
        ? null
        : ({ field: name, op, value: first } as Filter);
    case "none":
      return { field: name, op } as Filter;
  }
}

// A required filter is always active: a query that lost it, from a URL, a chip, Reset or a clear, gets its initial values back.
export function withRequiredFilters(
  def: BaseGridDef,
  query: QueryState,
  filters: FilterDef[],
  capabilities: DataSourceCapabilities,
): QueryState {
  const added = listFilterDefs(def, filters).flatMap((filter) => {
    if (
      !filter.required ||
      query.filters.some((item) => item.field === filter.name)
    ) {
      return [];
    }
    const [op] = listFilterDefOps(
      listAllowedOps(capabilities, filter.name),
      filter,
    );
    const values = filter.initialValues ?? [];
    const empty =
      values.length === 0 && getOperatorValue(op ?? "blank") !== "none";
    const seeded = op && !empty ? toDefFilter(filter.name, op, values) : null;
    return seeded ? [seeded] : [];
  });
  return added.length === 0
    ? query
    : { ...query, filters: [...query.filters, ...added], cursor: null };
}
