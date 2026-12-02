import {
  resolveMaxValues,
  type BaseFieldDef,
  type GridValue,
} from "./grid-def.ts";
import type { Problem } from "./problems.ts";

export const CELL_TEXT_MAX_LENGTH = 2000;

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUL = "\u0000";

function problem(
  code: string,
  field: BaseFieldDef,
  params: Record<string, string | number> = {},
): Problem {
  return { code, params: { field: field.key, ...params } };
}

export function isIsoDay(text: string): boolean {
  const match = ISO_DAY.exec(text);
  if (!match) {
    return false;
  }
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function validateText(field: BaseFieldDef, value: string): Problem | null {
  if (value.includes(NUL)) {
    return problem("wrong_type", field);
  }
  return value.length > CELL_TEXT_MAX_LENGTH
    ? problem("too_long", field, { max: CELL_TEXT_MAX_LENGTH })
    : null;
}

function validateOption(field: BaseFieldDef, value: string): Problem | null {
  if (!field.options) {
    return validateText(field, value);
  }
  return field.options.some((option) => option.value === value)
    ? null
    : problem("not_an_option", field);
}

function validateArray(field: BaseFieldDef, value: GridValue): Problem | null {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || item === "")
  ) {
    return problem("wrong_type", field);
  }
  const max = resolveMaxValues(field);
  if (value.length > max) {
    return problem("too_many_values", field, { max });
  }
  if (new Set(value).size !== value.length) {
    return problem("repeated_value", field);
  }
  for (const item of value) {
    const found = validateOption(field, item);
    if (found) {
      return found;
    }
  }
  return null;
}

function validateScalar(field: BaseFieldDef, value: GridValue): Problem | null {
  switch (field.type) {
    case "text":
      return typeof value === "string"
        ? validateText(field, value)
        : problem("wrong_type", field);
    case "id":
      return typeof value === "string" && UUID.test(value)
        ? null
        : problem("wrong_type", field);
    case "enum":
      return typeof value === "string"
        ? validateOption(field, value)
        : problem("wrong_type", field);
    case "integer":
    case "money":
      return typeof value === "number" && Number.isSafeInteger(value)
        ? null
        : problem("wrong_type", field);
    case "decimal":
      return typeof value === "number" && Number.isFinite(value)
        ? null
        : problem("wrong_type", field);
    case "boolean":
      return typeof value === "boolean" ? null : problem("wrong_type", field);
    case "date":
      return typeof value === "string" && isIsoDay(value)
        ? null
        : problem("wrong_type", field);
    case "datetime":
      return typeof value === "string" &&
        ISO_INSTANT.test(value) &&
        !Number.isNaN(new Date(value).getTime())
        ? null
        : problem("wrong_type", field);
    case "array":
      return validateArray(field, value);
  }
}

// An expected value is what the user saw, so it is held only to the shape its column stores, never to the field's rules.
export function validateCellShape(
  field: BaseFieldDef,
  value: GridValue,
): Problem | null {
  if (value === null) {
    return null;
  }
  if (field.type === "array") {
    return Array.isArray(value) &&
      value.every((item) => typeof item === "string" && !item.includes(NUL))
      ? null
      : problem("wrong_type", field);
  }
  if (field.type === "text" || field.type === "enum") {
    return typeof value === "string" && !value.includes(NUL)
      ? null
      : problem("wrong_type", field);
  }
  return validateScalar(field, value);
}

// The one check a cell value passes before it is written, in the browser when an edit ends and at the source before it saves.
export function validateCellValue(
  field: BaseFieldDef,
  value: GridValue,
): Problem | null {
  if (Array.isArray(value) && value.length === 0 && field.type === "array") {
    return null;
  }
  if (value === null || (value === "" && field.type === "text")) {
    return field.nullable === true ? null : problem("required", field);
  }
  return validateScalar(field, value);
}
