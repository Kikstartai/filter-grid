import { isDateType, isNumberType, type BaseFieldDef } from "./grid-def.ts";

export const FILTER_TYPES = [
  "text",
  "number",
  "date",
  "choice",
  "array",
] as const;

export type FilterType = (typeof FILTER_TYPES)[number];

export const OPERATOR_VALUES = [
  "one",
  "pair",
  "list",
  "preset",
  "none",
] as const;

export type OperatorValue = (typeof OPERATOR_VALUES)[number];

export type IndexType = "filter" | "sort" | "text" | "array";

export interface OperatorDef {
  value: OperatorValue;
  filterTypes: readonly FilterType[];
  indexTypes: readonly IndexType[] | null;
}

const COMPARED = ["number", "date"] as const;
const SETS = ["choice", "array"] as const;
const TEXT_INDEX = ["text"] as const;
const SORT_INDEX = ["sort"] as const;

export const OPERATORS = {
  equals: {
    value: "one",
    filterTypes: ["text", ...COMPARED],
    indexTypes: ["filter", "sort"],
  },
  not_equals: {
    value: "one",
    filterTypes: ["text", ...COMPARED],
    indexTypes: null,
  },
  contains: { value: "one", filterTypes: ["text"], indexTypes: TEXT_INDEX },
  not_contains: { value: "one", filterTypes: ["text"], indexTypes: null },
  starts_with: { value: "one", filterTypes: ["text"], indexTypes: TEXT_INDEX },
  ends_with: { value: "one", filterTypes: ["text"], indexTypes: TEXT_INDEX },
  greater_than: { value: "one", filterTypes: COMPARED, indexTypes: SORT_INDEX },
  greater_or_equal: {
    value: "one",
    filterTypes: COMPARED,
    indexTypes: SORT_INDEX,
  },
  less_than: { value: "one", filterTypes: COMPARED, indexTypes: SORT_INDEX },
  less_or_equal: {
    value: "one",
    filterTypes: COMPARED,
    indexTypes: SORT_INDEX,
  },
  between: { value: "pair", filterTypes: COMPARED, indexTypes: SORT_INDEX },
  not_between: { value: "pair", filterTypes: COMPARED, indexTypes: null },
  in_period: { value: "preset", filterTypes: ["date"], indexTypes: SORT_INDEX },
  any_of: { value: "list", filterTypes: SETS, indexTypes: ["filter", "array"] },
  none_of: { value: "list", filterTypes: SETS, indexTypes: null },
  all_of: { value: "list", filterTypes: ["array"], indexTypes: ["array"] },
  blank: { value: "none", filterTypes: FILTER_TYPES, indexTypes: ["filter"] },
  not_blank: {
    value: "none",
    filterTypes: ["text", ...COMPARED, "choice"],
    indexTypes: ["filter"],
  },
} as const satisfies Record<string, OperatorDef>;

export type FilterOp = keyof typeof OPERATORS;

export type OpOfValue<S extends OperatorValue> = {
  [K in FilterOp]: (typeof OPERATORS)[K]["value"] extends S ? K : never;
}[FilterOp];

export const FILTER_OPS = Object.keys(OPERATORS) as FilterOp[];

export function isFilterOp(value: string): value is FilterOp {
  return Object.hasOwn(OPERATORS, value);
}

export function getOperatorValue(op: FilterOp): OperatorValue {
  return OPERATORS[op].value;
}

export function listIndexTypes(op: FilterOp): readonly IndexType[] {
  return OPERATORS[op].indexTypes ?? [];
}

export const TEXT_MATCH_OPS = FILTER_OPS.filter((op) =>
  listIndexTypes(op).includes("text"),
);

export function resolveFilterType(field: BaseFieldDef): FilterType {
  if (field.type === "array") {
    return "array";
  }
  const chosen =
    field.options !== undefined ||
    field.lookup !== undefined ||
    field.type === "enum" ||
    field.type === "boolean" ||
    field.type === "id";
  if (chosen) {
    return "choice";
  }
  if (isDateType(field.type)) {
    return "date";
  }
  return isNumberType(field.type) ? "number" : "text";
}

function takesOp(
  field: BaseFieldDef,
  filterType: FilterType,
  op: FilterOp,
): boolean {
  const filterTypes: readonly FilterType[] = OPERATORS[op].filterTypes;
  if (!filterTypes.includes(filterType)) {
    return false;
  }
  return getOperatorValue(op) !== "none" || field.nullable === true;
}

export function listFieldOps(field: BaseFieldDef): FilterOp[] {
  const filterType = resolveFilterType(field);
  return FILTER_OPS.filter((op) => takesOp(field, filterType, op));
}

export function isFieldOp(field: BaseFieldDef, op: FilterOp): boolean {
  return takesOp(field, resolveFilterType(field), op);
}

export function listFixedValues(field: BaseFieldDef): string[] | null {
  if (field.options) {
    return field.options.map((option) => option.value);
  }
  return field.type === "boolean" ? ["true", "false"] : null;
}

// Only the browser knows the viewer's calendar, and an exclusion over fixed values is answered as the values it keeps, so both are rewritten before a server sees them.
export function isLiteralOp(field: BaseFieldDef, op: FilterOp): boolean {
  return (
    (op === "in_period" && isDateType(field.type)) ||
    (op === "none_of" &&
      field.type !== "array" &&
      listFixedValues(field) !== null)
  );
}
