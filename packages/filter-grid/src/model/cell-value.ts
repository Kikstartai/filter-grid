import { compareDecimal, toDecimal, type Decimal } from "./decimal.ts";
import type { BaseFieldDef, GridValue } from "./grid-def.ts";
import { parseInstant } from "./instant.ts";
import { isCalendarDay } from "./query-validate.ts";
import { compareText } from "./text-order.ts";

export type CellValue = string | number | bigint | Decimal;

const DAY = /^\d{4}-\d{2}-\d{2}/;

function readNumber(cell: GridValue): number | null {
  if (cell === "" || typeof cell === "boolean") {
    return null;
  }
  const value = Number(cell);
  return Number.isFinite(value) ? value : null;
}

function readDay(text: string): string | null {
  const day = DAY.exec(text)?.[0];
  return day !== undefined && isCalendarDay(day) ? day : null;
}

function readBoolean(cell: GridValue): number | null {
  if (cell === true || cell === "true") {
    return 1;
  }
  return cell === false || cell === "false" ? 0 : null;
}

// A row in the browser is loose data, so an empty text in a field of another type, or a value that does not read as its type, is no value; each type reads as the value every source compares.
export function readCellValue(
  field: BaseFieldDef,
  cell: GridValue | undefined,
): CellValue | null {
  if (cell === null || cell === undefined || Array.isArray(cell)) {
    return null;
  }
  switch (field.type) {
    case "text":
    case "enum":
      return String(cell);
    case "id":
      return cell === "" ? null : String(cell).toLowerCase();
    case "integer":
    case "money":
      return readNumber(cell);
    case "decimal":
      return toDecimal(cell);
    case "boolean":
      return readBoolean(cell);
    case "date":
      return readDay(String(cell));
    case "datetime":
      return parseInstant(String(cell));
    case "array":
      return null;
  }
}

export function compareCellValues(a: CellValue, b: CellValue): number {
  if (typeof a === "string" && typeof b === "string") {
    return compareText(a, b);
  }
  if (typeof a === "object" && typeof b === "object") {
    return compareDecimal(a, b);
  }
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}
