import { validateCellShape, validateCellValue } from "./cell-validate.ts";
import {
  getField,
  getLaneField,
  resolveKeyField,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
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
  return keys.filter(
    (key) => getField(def, key) !== null && !reserved.includes(key),
  );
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

export function toEditFailure(edit: CellEdit, code: string): EditFailure {
  return {
    id: edit.id,
    field: edit.field,
    code,
    params: { field: edit.field },
  };
}

export function validateCellEdit(
  def: BaseGridDef,
  editable: ReadonlySet<string>,
  transitions: [string, string][],
  edit: CellEdit,
): EditFailure | null {
  const field = getField(def, edit.field);
  if (!field || !editable.has(edit.field)) {
    return toEditFailure(edit, "not_editable");
  }
  const problem = validateCellValue(field, edit.value);
  if (problem) {
    return { id: edit.id, field: edit.field, ...problem };
  }
  if (
    isLaneEdit(def, edit.field) &&
    !isTransitionAllowed(transitions, edit.expected, edit.value)
  ) {
    const refused = toEditFailure(edit, "transition_refused");
    return {
      ...refused,
      params: { ...refused.params, to: String(edit.value) },
    };
  }
  return null;
}

export function validateEditBatch(
  def: BaseGridDef,
  edits: CellEdit[],
  editLimit: number,
): Problem | null {
  if (edits.length > editLimit) {
    return { code: "too_many_edits", params: { max: editLimit } };
  }
  const cells = new Set<string>();
  for (const edit of edits) {
    const cell = toEditKey(edit.id, edit.field);
    const field = getField(def, edit.field);
    if (cells.has(cell) || (field && validateCellShape(field, edit.expected))) {
      return { code: "invalid_value", params: { field: edit.field } };
    }
    cells.add(cell);
  }
  return null;
}

const EDIT_KEY_SEPARATOR = "\u0000";

export function toEditKey(id: string, field: string): string {
  return `${id}${EDIT_KEY_SEPARATOR}${field}`;
}

export function fromEditKey(key: string): Pick<CellEdit, "id" | "field"> {
  const at = key.indexOf(EDIT_KEY_SEPARATOR);
  return { id: key.slice(0, at), field: key.slice(at + 1) };
}
