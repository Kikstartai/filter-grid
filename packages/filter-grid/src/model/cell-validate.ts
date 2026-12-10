import {
  resolveMaxValues,
  type BaseFieldDef,
  type GridValue,
} from "./grid-def.ts";
import type { Problem } from "./problems.ts";
import { isCalendarDay, NUL, UUID } from "./query-validate.ts";

export const CELL_TEXT_MAX_LENGTH = 2000;

// ASCII digits and in-range hours, minutes, seconds and offsets only, never 24:00, a leap second or another digit script, so every source accepts exactly what these do.
export const CELL_DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const CELL_INSTANT =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]{1,9})?)?(Z|[+-](0[0-9]|1[0-5]):[0-5][0-9])$/;

const DAY_LENGTH = 10;

export type CellTest =
  | "string"
  | "text_length"
  | "uuid"
  | "option"
  | "safe_integer"
  | "number"
  | "boolean"
  | "day"
  | "instant"
  | "strings"
  | "item_list"
  | "list_length"
  | "distinct"
  | "item_option"
  | "item_length";

// One test a cell value passes, its code and params when it fails; a value is refused by the first that fails, in the browser, in memory and in the SQL a source runs.
export interface CellCheck {
  test: CellTest;
  code: string;
  params: Record<string, number>;
}

function check(
  test: CellTest,
  code = "wrong_type",
  params: Record<string, number> = {},
): CellCheck {
  return { test, code, params };
}

const TEXT_LENGTH = check("text_length", "too_long", {
  max: CELL_TEXT_MAX_LENGTH,
});

// The tests a present value passes, in order.
export function listCellChecks(field: BaseFieldDef): CellCheck[] {
  switch (field.type) {
    case "text":
      return [check("string"), TEXT_LENGTH];
    case "id":
      return [check("uuid")];
    case "enum":
      return [
        check("string"),
        field.options ? check("option", "not_an_option") : TEXT_LENGTH,
      ];
    case "integer":
    case "money":
      return [check("safe_integer")];
    case "decimal":
      return [check("number")];
    case "boolean":
      return [check("boolean")];
    case "date":
      return [check("day")];
    case "datetime":
      return [check("instant")];
    case "array":
      return [
        check("item_list"),
        check("list_length", "too_many_values", {
          max: resolveMaxValues(field),
        }),
        check("distinct", "repeated_value"),
        field.options
          ? check("item_option", "not_an_option")
          : check("item_length", "too_long", { max: CELL_TEXT_MAX_LENGTH }),
      ];
  }
}

// An expected value is what the user saw, so it is held only to the shape its column stores, never to the field's rules.
export function listCellShapeChecks(field: BaseFieldDef): CellCheck[] {
  if (field.type === "array") {
    return [check("strings")];
  }
  if (field.type === "text" || field.type === "enum") {
    return [check("string")];
  }
  return listCellChecks(field).slice(0, 1);
}

// A text's length is counted in code points, not UTF-16 units, as every source counts it.
function countCharacters(text: string): number {
  let count = 0;
  for (const _ of text) {
    count += 1;
  }
  return count;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && !value.includes(NUL);
}

function isIsoInstant(value: unknown): boolean {
  return (
    typeof value === "string" &&
    CELL_INSTANT.test(value) &&
    isCalendarDay(value.slice(0, DAY_LENGTH))
  );
}

function listItems(value: GridValue): string[] {
  return Array.isArray(value) ? value : [];
}

export function isIsoDay(text: string): boolean {
  return CELL_DAY.test(text) && isCalendarDay(text);
}

export function passesCellTest(
  field: BaseFieldDef,
  test: CellTest,
  value: GridValue,
): boolean {
  const options = field.options ?? [];
  switch (test) {
    case "string":
      return isText(value);
    case "text_length":
      return countCharacters(String(value)) <= CELL_TEXT_MAX_LENGTH;
    case "uuid":
      return typeof value === "string" && UUID.test(value);
    case "option":
      return options.some((option) => option.value === value);
    case "safe_integer":
      return typeof value === "number" && Number.isSafeInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "day":
      return typeof value === "string" && isIsoDay(value);
    case "instant":
      return isIsoInstant(value);
    case "strings":
      return Array.isArray(value) && value.every(isText);
    case "item_list":
      return (
        Array.isArray(value) &&
        value.every((item) => isText(item) && item !== "")
      );
    case "list_length":
      return listItems(value).length <= resolveMaxValues(field);
    case "distinct":
      return new Set(listItems(value)).size === listItems(value).length;
    case "item_option":
      return listItems(value).every((item) =>
        options.some((option) => option.value === item),
      );
    case "item_length":
      return listItems(value).every(
        (item) => countCharacters(item) <= CELL_TEXT_MAX_LENGTH,
      );
    default: {
      const unknown: never = test;
      throw new Error(`unknown cell test ${String(unknown)}`);
    }
  }
}

export type CellBlank = "empty" | "blank" | "present";

// An empty list is a value of its own; null, or empty text on a text field, is blank, and takes only a nullable field.
export function resolveCellBlank(
  field: BaseFieldDef,
  value: GridValue,
): CellBlank {
  if (field.type === "array" && Array.isArray(value) && value.length === 0) {
    return "empty";
  }
  return value === null || (value === "" && field.type === "text")
    ? "blank"
    : "present";
}

function toCellProblem(field: BaseFieldDef, found: CellCheck): Problem {
  return { code: found.code, params: { field: field.key, ...found.params } };
}

function runCellChecks(
  field: BaseFieldDef,
  checks: CellCheck[],
  value: GridValue,
): Problem | null {
  const found = checks.find((item) => !passesCellTest(field, item.test, value));
  return found ? toCellProblem(field, found) : null;
}

export function validateCellShape(
  field: BaseFieldDef,
  value: GridValue,
): Problem | null {
  return value === null
    ? null
    : runCellChecks(field, listCellShapeChecks(field), value);
}

// The one check a cell value passes before it is written, in the browser when an edit ends and at the source before it saves.
export function validateCellValue(
  field: BaseFieldDef,
  value: GridValue,
): Problem | null {
  const blank = resolveCellBlank(field, value);
  if (blank === "empty") {
    return null;
  }
  if (blank === "blank") {
    return field.nullable === true
      ? null
      : { code: "required", params: { field: field.key } };
  }
  return runCellChecks(field, listCellChecks(field), value);
}
