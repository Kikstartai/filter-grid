import {
  getField,
  isDateType,
  isNumberType,
  type BaseFieldDef,
  type BaseGridDef,
  type FilterControl,
  type FilterEntry,
} from "./grid-def.ts";
import { getFilterValueType, type FilterOp } from "./operators.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { listAllowedOps, type DataSourceCapabilities } from "./capabilities.ts";

export interface GridFilter {
  field: string;
  label: string;
  control?: FilterControl;
  operator?: FilterOp;
  parked: boolean;
  required: boolean;
  initialValues: string[];
}

export const SORT_TYPES = ["text", "number", "date"] as const;

export type SortType = (typeof SORT_TYPES)[number];

export function resolveSortType(field: BaseFieldDef): SortType {
  if (isDateType(field.type)) {
    return "date";
  }
  return isNumberType(field.type) ? "number" : "text";
}

function normalizeFilterEntry(
  def: BaseGridDef,
  entry: FilterEntry,
): GridFilter | null {
  const own = typeof entry === "string" ? { field: entry } : entry;
  const field = getField(def, own.field);
  if (!field) {
    return null;
  }
  return {
    field: own.field,
    label: own.label ?? field.label,
    ...(own.control ? { control: own.control } : {}),
    ...(own.operator ? { operator: own.operator } : {}),
    parked: own.parked === true,
    required: own.required === true,
    initialValues: own.initialValues ?? [],
  };
}

const gridFilters = new WeakMap<BaseGridDef, GridFilter[]>();

// The def's filters list is the one place a field becomes filterable; its order is the bar's, and an entry naming no field is dropped.
export function listGridFilters(def: BaseGridDef): GridFilter[] {
  const known = gridFilters.get(def);
  if (known) {
    return known;
  }
  const seen = new Set<string>();
  const listed = (def.filters ?? []).flatMap((entry) => {
    const filter = normalizeFilterEntry(def, entry);
    if (!filter || seen.has(filter.field)) {
      return [];
    }
    seen.add(filter.field);
    return [filter];
  });
  gridFilters.set(def, listed);
  return listed;
}

export function getGridFilter(
  def: BaseGridDef,
  key: string,
): GridFilter | null {
  return listGridFilters(def).find((filter) => filter.field === key) ?? null;
}

export function isFilterField(def: BaseGridDef, key: string): boolean {
  return getGridFilter(def, key) !== null;
}

export function listSortableFields<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
): F[] {
  return def.fields.filter((field) => field.sortable === true);
}

export function resolveFilterField(
  field: BaseFieldDef,
  filter: GridFilter,
): BaseFieldDef {
  return { ...field, label: filter.label };
}

// A fixed operator is the only one the control offers; otherwise every operator the field's filter type takes that the grid allows.
export function listFilterOps(
  allowed: FilterOp[],
  filter: GridFilter,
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
  switch (getFilterValueType(op)) {
    case "list":
      return { field: name, op, values } as Filter;
    case "between":
      return first === null && second === null
        ? null
        : ({ field: name, op, min: first, max: second } as Filter);
    case "period":
      return first === null
        ? null
        : ({ field: name, op, preset: first } as Filter);
    case "value":
      return first === null
        ? null
        : ({ field: name, op, value: first } as Filter);
    case "blank":
      return { field: name, op } as Filter;
  }
}

// A required filter is always active: a query that lost it, from a URL, a chip, Reset or a clear, gets its initial values back.
export function withRequiredFilters(
  def: BaseGridDef,
  query: QueryState,
  capabilities: DataSourceCapabilities,
): QueryState {
  const added = listGridFilters(def).flatMap((filter) => {
    if (
      !filter.required ||
      query.filters.some((item) => item.field === filter.field)
    ) {
      return [];
    }
    const [op] = listFilterOps(
      listAllowedOps(capabilities, filter.field),
      filter,
    );
    const values = filter.initialValues;
    const empty =
      values.length === 0 && getFilterValueType(op ?? "blank") !== "blank";
    const seeded = op && !empty ? toDefFilter(filter.field, op, values) : null;
    return seeded ? [seeded] : [];
  });
  return added.length === 0
    ? query
    : { ...query, filters: [...query.filters, ...added], cursor: null };
}

export function hasRequiredFilters(def: BaseGridDef): boolean {
  return listGridFilters(def).some((filter) => filter.required);
}
