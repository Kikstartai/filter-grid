import {
  CONTROL_OPS,
  getField,
  isDateType,
  isNumberType,
  type BaseFieldDef,
  type BaseGridDef,
  type FilterControl,
  type FilterDef,
} from "./grid-def.ts";
import {
  getFilterValueType,
  resolveFilterType,
  type FilterOp,
  type FilterType,
  type FilterValueType,
} from "./operators.ts";
import { isDatePreset } from "./date-presets.ts";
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
  min?: number;
  max?: number;
  step?: number;
}

export const SORT_TYPES = ["text", "number", "date"] as const;

export type SortType = (typeof SORT_TYPES)[number];

export function resolveSortType(field: BaseFieldDef): SortType {
  if (isDateType(field.type)) {
    return "date";
  }
  return isNumberType(field.type) ? "number" : "text";
}

function normalizeFilterDef(
  def: BaseGridDef,
  entry: string | FilterDef,
): GridFilter | null {
  const own = typeof entry === "string" ? { field: entry } : entry;
  const field = getField(def, own.field);
  if (!field) {
    return null;
  }
  const operator =
    own.operator ?? (own.control ? CONTROL_OPS[own.control] : undefined);
  return {
    field: own.field,
    label: own.label ?? field.label,
    ...(own.control ? { control: own.control } : {}),
    ...(operator ? { operator } : {}),
    parked: own.parked === true,
    required: own.required === true,
    initialValues: own.initialValues ?? [],
    ...(own.min === undefined ? {} : { min: own.min }),
    ...(own.max === undefined ? {} : { max: own.max }),
    ...(own.step === undefined ? {} : { step: own.step }),
  };
}

const gridFilters = new WeakMap<BaseGridDef, GridFilter[]>();

export function listGridFilters(def: BaseGridDef): GridFilter[] {
  const known = gridFilters.get(def);
  if (known) {
    return known;
  }
  const seen = new Set<string>();
  const listed = (def.filters ?? []).flatMap((entry) => {
    const filter = normalizeFilterDef(def, entry);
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
  return [...new Set(def.sorts ?? [])].flatMap((key) => {
    const field = getField(def, key);
    return field ? [field] : [];
  });
}

export function listOfferedSorts<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
  capabilities: DataSourceCapabilities,
): F[] {
  return listSortableFields(def).filter((field) =>
    capabilities.sortFields.includes(field.key),
  );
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
      return values.length === 0
        ? null
        : ({ field: name, op, values } as Filter);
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

const STARTING_OPS: Record<FilterType, FilterOp> = {
  text: "contains",
  number: "between",
  date: "in_period",
  choice: "in",
  array: "in",
};

export interface OpChoice {
  op: FilterOp;
  disabled?: boolean;
}

export function resolveStartingOp(
  field: BaseFieldDef,
  ops: OpChoice[],
): FilterOp {
  const open = ops.filter((item) => !item.disabled);
  const preferred = STARTING_OPS[resolveFilterType(field)];
  const pick =
    open.find((item) => item.op === preferred) ??
    open[0] ??
    ops.find((item) => item.op === preferred) ??
    ops[0];
  return pick?.op ?? preferred;
}

const SEED_FITS: Record<FilterValueType, (values: string[]) => boolean> = {
  list: (values) => values.length > 0,
  value: (values) => values.length === 1,
  period: (values) => values.length === 1 && isDatePreset(values[0] ?? ""),
  between: (values) => values.length === 2,
  blank: () => false,
};

// The operator that holds the def's initial values: a period for one preset, else the first allowed one whose value takes exactly that many, so no value is dropped or read as the wrong kind.
export function resolveSeedOp(
  ops: FilterOp[],
  values: string[],
): FilterOp | null {
  const fits = (op: FilterOp) => SEED_FITS[getFilterValueType(op)](values);
  return (
    ops.find((op) => getFilterValueType(op) === "period" && fits(op)) ??
    ops.find(fits) ??
    null
  );
}

export function seedGridFilter(
  def: BaseGridDef,
  filter: GridFilter,
  capabilities: DataSourceCapabilities,
): Filter | null {
  if (!getField(def, filter.field)) {
    return null;
  }
  const ops = listFilterOps(listAllowedOps(capabilities, filter.field), filter);
  const op =
    filter.operator === undefined
      ? resolveSeedOp(ops, filter.initialValues)
      : (ops[0] ?? null);
  return op ? toDefFilter(filter.field, op, filter.initialValues) : null;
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
    const seeded = seedGridFilter(def, filter, capabilities);
    return seeded ? [seeded] : [];
  });
  return added.length === 0
    ? query
    : { ...query, filters: [...query.filters, ...added], cursor: null };
}

export function hasRequiredFilters(def: BaseGridDef): boolean {
  return listGridFilters(def).some((filter) => filter.required);
}
