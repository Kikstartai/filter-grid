import {
  getField,
  getLaneField,
  isCalculatedField,
  resolveKeyField,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldType,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import type { GridFeatures } from "./data-source.ts";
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
  rows: GridRow[];
}

export interface EditsRefused {
  saved: false;
  failures: EditFailure[];
}

export type SaveEditsResult = EditsSaved | EditsRefused;

export const DEFAULT_EDIT_LIMIT = 500;

export type CellComparison = "minute" | "float" | "blank_text" | "exact";

// The SQL that guards a save compares the same way, so a value the browser takes as unchanged is one the server takes as unchanged.
export function resolveCellComparison(field: BaseFieldDef): CellComparison {
  if (field.type === "datetime") {
    return "minute";
  }
  if (field.type === "decimal") {
    return "float";
  }
  return field.type === "text" && field.nullable ? "blank_text" : "exact";
}

const MINUTE_MS = 60_000;

function toMinute(value: GridValue): number {
  return Math.floor(new Date(String(value)).getTime() / MINUTE_MS);
}

function sameExact(field: BaseFieldDef, a: GridValue, b: GridValue): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, at) => item === b[at])
    );
  }
  if (field.type === "date") {
    return String(a).slice(0, 10) === String(b).slice(0, 10);
  }
  if (typeof a === "number" || typeof b === "number") {
    return Number(a) === Number(b);
  }
  return a === b;
}

export function sameCellValue(
  field: BaseFieldDef,
  a: GridValue | undefined,
  b: GridValue | undefined,
): boolean {
  const comparison = resolveCellComparison(field);
  const [left, right] = [a, b].map((value) =>
    value === undefined || (comparison === "blank_text" && value === "")
      ? null
      : value,
  ) as [GridValue, GridValue];
  if (left === null || right === null) {
    return left === right;
  }
  if (comparison === "minute") {
    const [from, to] = [toMinute(left), toMinute(right)];
    return Number.isNaN(from) || Number.isNaN(to)
      ? left === right
      : from === to;
  }
  if (comparison === "float") {
    return Number(left) === Number(right);
  }
  return sameExact(field, left, right);
}

export function listEditableFields(def: BaseGridDef, keys: string[]): string[] {
  const reserved = [resolveKeyField(def), def.reorderField];
  return keys.filter((key) => {
    const field = getField(def, key);
    return (
      field !== null && !isCalculatedField(field) && !reserved.includes(key)
    );
  });
}

// The fields the grid lets the user edit: the application's list, only where it can save, so Edit mode is allowed exactly when this is not empty.
export function listGridEditableFields(
  def: BaseGridDef,
  keys: string[],
  features: Pick<GridFeatures, "saveEdits">,
): string[] {
  return features.saveEdits ? listEditableFields(def, keys) : [];
}

export const EDITOR_TYPES: FieldType[] = ["text"];

export type ReadOnlyCode = "edit-read-only" | "edit-no-editor";

export function resolveReadOnlyCode(
  field: BaseFieldDef,
  editable: string[],
): ReadOnlyCode | null {
  if (!editable.includes(field.key)) {
    return "edit-read-only";
  }
  return EDITOR_TYPES.includes(field.type) ? null : "edit-no-editor";
}

export function isFieldEditable(
  field: BaseFieldDef,
  editable: string[],
): boolean {
  return resolveReadOnlyCode(field, editable) === null;
}

export function isLaneEdit(def: BaseGridDef, key: string): boolean {
  return getLaneField(def)?.key === key;
}

// One rule for every lane step the browser offers or a source checks: the transitions hold the pair, a blank lane read as empty text.
export function isTransitionAllowed(
  transitions: [string, string][],
  from: GridValue,
  to: GridValue,
): boolean {
  const start = String(from ?? "");
  const end = String(to ?? "");
  return transitions.some(
    ([before, after]) => before === start && after === end,
  );
}

// Staying in the lane is no step, for a move and an edit alike.
export function isLaneStepAllowed(
  transitions: [string, string][],
  from: GridValue,
  to: GridValue,
): boolean {
  return (
    String(from ?? "") === String(to ?? "") ||
    isTransitionAllowed(transitions, from, to)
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
