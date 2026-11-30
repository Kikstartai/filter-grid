import {
  getField,
  getLaneField,
  resolveKeyField,
  type BaseFieldDef,
  type BaseGridDef,
  type GridValue,
} from "./grid-def.ts";
import type { Problem } from "./problems.ts";

export interface CellEdit {
  id: string;
  field: string;
  value: GridValue;
  expected: GridValue;
}

export interface EditFailure extends Problem {
  id: string;
  field: string;
  current?: GridValue;
}

export interface EditsSaved {
  saved: true;
}

export interface EditsRefused {
  saved: false;
  failures: EditFailure[];
}

export type SaveEditsResult = EditsSaved | EditsRefused;

export interface EditBody {
  edits: CellEdit[];
}

const MINUTE_MS = 60_000;

function isEmptyValue(value: GridValue | undefined): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

function toMinute(value: GridValue): number {
  return Math.floor(new Date(String(value)).getTime() / MINUTE_MS);
}

// A date-time is edited to the minute, so two values in the same minute are the same cell value.
export function sameCellValue(
  field: BaseFieldDef,
  a: GridValue | undefined,
  b: GridValue | undefined,
): boolean {
  if (isEmptyValue(a) || isEmptyValue(b)) {
    return isEmptyValue(a) && isEmptyValue(b);
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, at) => item === b[at])
    );
  }
  if (field.type === "datetime") {
    const [left, right] = [toMinute(a as GridValue), toMinute(b as GridValue)];
    return Number.isNaN(left) || Number.isNaN(right) ? a === b : left === right;
  }
  if (field.type === "date") {
    return String(a).slice(0, 10) === String(b).slice(0, 10);
  }
  if (typeof a === "number" || typeof b === "number") {
    return Number(a) === Number(b);
  }
  return a === b;
}

export function isEditableField(def: BaseGridDef, key: string): boolean {
  return (
    getField(def, key) !== null &&
    key !== resolveKeyField(def) &&
    key !== def.reorderField
  );
}

export function listEditableFields(def: BaseGridDef, keys: string[]): string[] {
  return keys.filter((key) => isEditableField(def, key));
}

export function isLaneEdit(def: BaseGridDef, key: string): boolean {
  return getLaneField(def)?.key === key;
}

export function isTransitionAllowed(
  transitions: [string, string][],
  from: GridValue,
  to: GridValue,
): boolean {
  return transitions.some(
    ([before, after]) => before === String(from) && after === String(to),
  );
}

const EDIT_KEY_SEPARATOR = "\u0000";

export function toEditKey(id: string, field: string): string {
  return `${id}${EDIT_KEY_SEPARATOR}${field}`;
}

export function fromEditKey(key: string): Pick<CellEdit, "id" | "field"> {
  const at = key.indexOf(EDIT_KEY_SEPARATOR);
  return { id: key.slice(0, at), field: key.slice(at + 1) };
}
