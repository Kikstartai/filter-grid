import { validateCellShape, validateCellValue } from "./cell-validate.ts";
import {
  isLaneEdit,
  isLaneStepAllowed,
  listEditableFields,
  sameCellValue,
  toEditKey,
  type CellEdit,
  type EditFailure,
} from "./edits.ts";
import {
  getField,
  resolveKeyField,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import { isMoveKey, normalizeRowKey, readRequest } from "./move-check.ts";
import { SourceError, type ProblemParams } from "./problems.ts";

export type EditTest =
  | "list"
  | "limit"
  | "key"
  | "repeated"
  | "expected"
  | "editable"
  | "value"
  | "step"
  | "row"
  | "held";

// A list check refuses the whole save; a cell check and a rows check refuse the cell, each cell by the first that fails, and nothing is written while any cell fails.
export interface EditCheck {
  test: EditTest;
  phase: "list" | "cell" | "rows";
  code: string | null;
}

// The checks of a save, in order, in every source: the list's shape, its size, its keys, a cell named twice and each expected value's shape refuse the whole save; then each cell's field, value and lane step, and, with its row locked, the row and the value it holds. The value check's code is the first cell check its value fails.
export const EDIT_CHECKS: readonly EditCheck[] = [
  { test: "list", phase: "list", code: "invalid_value" },
  { test: "limit", phase: "list", code: "too_many_edits" },
  { test: "key", phase: "list", code: "invalid_value" },
  { test: "repeated", phase: "list", code: "invalid_value" },
  { test: "expected", phase: "list", code: "invalid_value" },
  { test: "editable", phase: "cell", code: "not_editable" },
  { test: "value", phase: "cell", code: null },
  { test: "step", phase: "cell", code: "transition_refused" },
  { test: "row", phase: "rows", code: "unknown_row" },
  { test: "held", phase: "rows", code: "conflict" },
];

export interface EditLimits {
  editLimit: number;
}

export interface EditRules {
  editable: string[];
  transitions: [string, string][];
}

function isCellEdit(value: unknown): value is CellEdit {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const edit = value as Partial<CellEdit>;
  return (
    typeof edit.id === "string" &&
    typeof edit.field === "string" &&
    edit.value !== undefined &&
    edit.expected !== undefined
  );
}

// The params of a list refusal: the list itself, the limit, the key field, or the field of the cell that failed.
export function toEditListParams(
  def: BaseGridDef,
  test: EditTest,
  limits: EditLimits,
  field: string,
): ProblemParams {
  switch (test) {
    case "list":
      return { field: "edits" };
    case "limit":
      return { max: limits.editLimit };
    case "key":
      return { field: resolveKeyField(def) };
    default:
      return { field };
  }
}

function findListFailure(
  def: BaseGridDef,
  test: EditTest,
  given: unknown,
  limits: EditLimits,
): string | null {
  const edits = given as CellEdit[];
  switch (test) {
    case "list":
      return Array.isArray(given) && given.every(isCellEdit) ? null : "";
    case "limit":
      return edits.length > limits.editLimit ? "" : null;
    case "key":
      return edits.every((edit) => isMoveKey(def, edit.id)) ? null : "";
    case "repeated": {
      const cells = new Set<string>();
      for (const edit of edits) {
        const cell = toEditKey(normalizeRowKey(def, edit.id), edit.field);
        if (cells.has(cell)) {
          return edit.field;
        }
        cells.add(cell);
      }
      return null;
    }
    case "expected": {
      const wrong = edits.find((edit) => {
        const field = getField(def, edit.field);
        return field !== null && validateCellShape(field, edit.expected);
      });
      return wrong ? wrong.field : null;
    }
    default:
      return null;
  }
}

// Every source reads a save first through this: the list as JSON, the form every source receives it in, refused whole by the first list check that fails, with each key as Postgres prints it. Postgres's jsonb holds no NUL and no lone surrogate, so a list holding one is refused here, before it is sent.
export function normalizeCellEdits(
  def: BaseGridDef,
  given: unknown,
  limits: EditLimits,
): CellEdit[] {
  const read = readRequest(given);
  for (const check of EDIT_CHECKS) {
    if (check.phase !== "list") {
      continue;
    }
    const field = findListFailure(def, check.test, read, limits);
    if (field !== null) {
      throw new SourceError(
        check.code ?? "invalid_value",
        toEditListParams(def, check.test, limits, field),
      );
    }
  }
  return (read as CellEdit[]).map((edit) => ({
    id: normalizeRowKey(def, edit.id),
    field: edit.field,
    value: edit.value,
    expected: edit.expected,
  }));
}

function failCell(
  edit: CellEdit,
  code: string,
  params: ProblemParams = {},
  current?: GridValue,
): EditFailure {
  return {
    id: edit.id,
    field: edit.field,
    code,
    params: { field: edit.field, ...params },
    ...(current === undefined ? {} : { current }),
  };
}

function findCellFailure(
  def: BaseGridDef,
  editable: Set<string>,
  transitions: [string, string][],
  edit: CellEdit,
  row: GridRow | undefined,
): EditFailure | null {
  const field = getField(def, edit.field);
  if (field === null || !editable.has(edit.field)) {
    return failCell(edit, "not_editable");
  }
  const problem = validateCellValue(field, edit.value);
  if (problem) {
    return { id: edit.id, field: edit.field, ...problem };
  }
  if (
    isLaneEdit(def, edit.field) &&
    !isLaneStepAllowed(transitions, edit.expected, edit.value)
  ) {
    return failCell(edit, "transition_refused", {
      to: String(edit.value ?? ""),
    });
  }
  if (row === undefined) {
    return failCell(edit, "unknown_row");
  }
  const current = row[edit.field] ?? null;
  return sameCellValue(field, current, edit.expected)
    ? null
    : failCell(edit, "conflict", {}, current);
}

// The memory source's evaluation of the cell and rows checks over its rows by key, on edits normalizeCellEdits read: each cell refused by the first check that fails.
export function evaluateEditChecks(
  def: BaseGridDef,
  edits: CellEdit[],
  rules: EditRules,
  rows: Map<string, GridRow>,
): EditFailure[] {
  const editable = new Set(listEditableFields(def, rules.editable));
  return edits.flatMap(
    (edit) =>
      findCellFailure(
        def,
        editable,
        rules.transitions,
        edit,
        rows.get(edit.id),
      ) ?? [],
  );
}
