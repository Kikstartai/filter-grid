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

export interface OperatorDef {
  value: OperatorValue;
  filterTypes: readonly FilterType[];
}

const COMPARED = ["number", "date"] as const;
const SETS = ["choice", "array"] as const;

export const OPERATORS = {
  one: {
    eq: ["text", ...COMPARED],
    neq: ["text", ...COMPARED],
    contains: ["text"],
    not_contains: ["text"],
    starts_with: ["text"],
    ends_with: ["text"],
    gt: COMPARED,
    gte: COMPARED,
    lt: COMPARED,
    lte: COMPARED,
  },
  pair: { between: COMPARED, not_between: COMPARED },
  preset: { in_period: ["date"] },
  list: { in: SETS, none_of: SETS, all_of: ["array"] },
  none: { blank: FILTER_TYPES, not_blank: ["text", ...COMPARED, "choice"] },
} as const satisfies Record<
  OperatorValue,
  Record<string, readonly FilterType[]>
>;

export type ValueOp = keyof typeof OPERATORS.one;
export type PairOp = keyof typeof OPERATORS.pair;
export type PresetOp = keyof typeof OPERATORS.preset;
export type ListOp = keyof typeof OPERATORS.list;
export type BlankOp = keyof typeof OPERATORS.none;
export type FilterOp = ValueOp | PairOp | PresetOp | ListOp | BlankOp;

const OPERATOR_DEFS = new Map<string, OperatorDef>(
  Object.entries(OPERATORS).flatMap(([value, ops]) =>
    Object.entries(ops).map(([op, filterTypes]): [string, OperatorDef] => [
      op,
      { value: value as OperatorValue, filterTypes },
    ]),
  ),
);

function getOperatorDef(op: FilterOp): OperatorDef {
  return OPERATOR_DEFS.get(op) as OperatorDef;
}

export const FILTER_OPS = [...OPERATOR_DEFS.keys()] as FilterOp[];

export function isFilterOp(value: string): value is FilterOp {
  return OPERATOR_DEFS.has(value);
}

export function getOperatorValue(op: FilterOp): OperatorValue {
  return getOperatorDef(op).value;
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

function takesOp(
  field: BaseFieldDef,
  filterType: FilterType,
  op: FilterOp,
): boolean {
  if (!getOperatorDef(op).filterTypes.includes(filterType)) {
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

// A set field takes its value as a one-item list; every other filter type takes equals, the operator its equality index answers.
export function resolveGroupOp(field: BaseFieldDef): "in" | "eq" {
  const filterType = resolveFilterType(field);
  return filterType === "choice" || filterType === "array" ? "in" : "eq";
}
