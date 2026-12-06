import { readCellValue } from "./cell-value.ts";
import {
  getField,
  resolveKeyField,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import { formatInstant } from "./instant.ts";

// Each value type has one form on a page, whatever the source answered: a number as a number, a day as YYYY-MM-DD, an instant in UTC with its microseconds and no trailing zeros, an id in lowercase, and a value that does not read as its type as blank.
export function toWireValue(
  field: BaseFieldDef,
  value: GridValue | undefined,
): GridValue {
  if (field.type === "array") {
    return Array.isArray(value)
      ? value.filter((item) => item !== null).map(String)
      : null;
  }
  const read = readCellValue(field, value);
  if (read === null) {
    return null;
  }
  if (typeof read === "bigint") {
    return formatInstant(read);
  }
  if (field.type === "boolean") {
    return read === 1;
  }
  if (field.type === "decimal") {
    return Number(value);
  }
  return typeof read === "object" ? null : read;
}

export function toWireRow(def: BaseGridDef, row: GridRow): GridRow {
  const wire: GridRow = { ...row };
  for (const field of def.fields) {
    if (field.key in row) {
      wire[field.key] = toWireValue(field, row[field.key]);
    }
  }
  return wire;
}

export function toWireRows(def: BaseGridDef, rows: GridRow[]): GridRow[] {
  return rows.map((row) => toWireRow(def, row));
}

export function toWireKey(def: BaseGridDef, id: string): string {
  const field = getField(def, resolveKeyField(def));
  const wire = field ? toWireValue(field, id) : id;
  return wire === null ? id : String(wire);
}
