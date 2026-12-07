import { isDateType, isNumberType, type BaseFieldDef } from "./grid-def.ts";

export const FILTER_TYPES = [
  "text",
  "number",
  "date",
  "choice",
  "array",
] as const;

export type FilterType = (typeof FILTER_TYPES)[number];

export type FilterValueType = "value" | "between" | "period" | "list" | "blank";

export const VALUE_OPS = [
  "eq",
  "neq",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "gt",
  "gte",
  "lt",
  "lte",
] as const;
export const BETWEEN_OPS = ["between", "not_between"] as const;
export const PERIOD_OPS = ["in_period"] as const;
export const LIST_OPS = ["in", "none_of", "all_of"] as const;
export const BLANK_OPS = ["blank", "not_blank"] as const;

export type ValueOp = (typeof VALUE_OPS)[number];
export type BetweenOp = (typeof BETWEEN_OPS)[number];
export type PeriodOp = (typeof PERIOD_OPS)[number];
export type ListOp = (typeof LIST_OPS)[number];
export type BlankOp = (typeof BLANK_OPS)[number];
export type FilterOp = ValueOp | BetweenOp | PeriodOp | ListOp | BlankOp;

export const FILTER_VALUE_TYPES = {
  eq: "value",
  neq: "value",
  contains: "value",
  not_contains: "value",
  starts_with: "value",
  ends_with: "value",
  gt: "value",
  gte: "value",
  lt: "value",
  lte: "value",
  between: "between",
  not_between: "between",
  in_period: "period",
  in: "list",
  none_of: "list",
  all_of: "list",
  blank: "blank",
  not_blank: "blank",
} as const satisfies Record<FilterOp, FilterValueType>;

export const OPERATORS = {
  text: [
    "eq",
    "neq",
    "contains",
    "not_contains",
    "starts_with",
    "ends_with",
    "blank",
    "not_blank",
  ],
  number: [
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "between",
    "not_between",
    "blank",
    "not_blank",
  ],
  date: [
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "between",
    "not_between",
    "in_period",
    "blank",
    "not_blank",
  ],
  choice: ["in", "none_of", "blank", "not_blank"],
  array: ["in", "none_of", "all_of", "blank"],
} as const satisfies Record<FilterType, readonly FilterOp[]>;

export const FILTER_OPS: readonly FilterOp[] = [
  ...VALUE_OPS,
  ...BETWEEN_OPS,
  ...PERIOD_OPS,
  ...LIST_OPS,
  ...BLANK_OPS,
];

export function isFilterOp(value: string): value is FilterOp {
  return Object.hasOwn(FILTER_VALUE_TYPES, value);
}

export function getFilterValueType(op: FilterOp): FilterValueType {
  return FILTER_VALUE_TYPES[op];
}

export const TEXT_MATCH_OPS: FilterOp[] = [
  "contains",
  "starts_with",
  "ends_with",
];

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

function listTypeOps(filterType: FilterType): readonly FilterOp[] {
  return OPERATORS[filterType];
}

function takesBlank(field: BaseFieldDef, op: FilterOp): boolean {
  return getFilterValueType(op) !== "blank" || field.nullable === true;
}

export function listFieldOps(field: BaseFieldDef): FilterOp[] {
  return listTypeOps(resolveFilterType(field)).filter((op) =>
    takesBlank(field, op),
  );
}

export function isFieldOp(field: BaseFieldDef, op: FilterOp): boolean {
  return (
    listTypeOps(resolveFilterType(field)).includes(op) && takesBlank(field, op)
  );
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

// A set field takes its value as a one-item list; every other filter type takes equals, the operator its equality index answers.
export function resolveGroupOp(field: BaseFieldDef): "in" | "eq" {
  return isListField(field) ? "in" : "eq";
}

export function isListField(field: BaseFieldDef): boolean {
  const filterType = resolveFilterType(field);
  return filterType === "choice" || filterType === "array";
}
