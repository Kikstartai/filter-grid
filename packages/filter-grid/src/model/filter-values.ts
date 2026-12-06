import { resolveMaxValues, type BaseFieldDef } from "./grid-def.ts";
import {
  getFilterValueType,
  listFixedValues,
  type FilterOp,
} from "./operators.ts";
import type { Filter, ListFilter } from "./query-state.ts";

const DAY_LENGTH = 10;

export function fromDayBound(bound: string): string {
  return bound.slice(0, DAY_LENGTH);
}

export function toNumberBound(
  field: BaseFieldDef,
  value: number | null,
): string | null {
  if (value === null) {
    return null;
  }
  if (field.type === "decimal") {
    return String(value);
  }
  return String(Math.round(field.type === "money" ? value * 100 : value));
}

export function fromNumberBound(
  field: BaseFieldDef,
  bound: string | null,
): number | null {
  if (bound === null) {
    return null;
  }
  return field.type === "money" ? Number(bound) / 100 : Number(bound);
}

export function expandNoneOf(
  field: BaseFieldDef,
  filter: ListFilter,
): ListFilter {
  const excluded = filter.values;
  const kept: (string | null)[] = (listFixedValues(field) ?? []).filter(
    (value) => !excluded.includes(value),
  );
  const blank = field.nullable === true && !excluded.includes(null);
  return {
    field: filter.field,
    op: "in",
    values: blank ? [...kept, null] : kept,
  };
}

export function canExpandNoneOf(
  field: BaseFieldDef,
  filter: ListFilter,
): boolean {
  const size = expandNoneOf(field, filter).values.length;
  return size > 0 && size <= resolveMaxValues(field);
}

function firstValue(filter: Filter): string | null {
  if ("value" in filter) {
    return filter.value;
  }
  if ("min" in filter) {
    return filter.min ?? filter.max;
  }
  if ("values" in filter) {
    return filter.values.find((value) => value !== null) ?? null;
  }
  return null;
}

// A control that changes operator keeps what it can of the value, so "between 5 and 9" turned into "greater than" is "greater than 5".
export function convertFilter(filter: Filter, op: FilterOp): Filter | null {
  const { field } = filter;
  if (filter.op === op) {
    return filter;
  }
  switch (getFilterValueType(op)) {
    case "blank":
      return { field, op } as Filter;
    case "list": {
      const values = "values" in filter ? filter.values : [];
      const kept =
        op === "all_of" ? values.filter((value) => value !== null) : values;
      return kept.length > 0 ? ({ field, op, values: kept } as Filter) : null;
    }
    case "value": {
      const value = "values" in filter ? null : firstValue(filter);
      return value === null ? null : ({ field, op, value } as Filter);
    }
    case "between": {
      if ("min" in filter) {
        return { field, op, min: filter.min, max: filter.max } as Filter;
      }
      const value = "value" in filter ? filter.value : null;
      return value === null
        ? null
        : ({ field, op, min: value, max: value } as Filter);
    }
    case "period":
      return null;
  }
}
