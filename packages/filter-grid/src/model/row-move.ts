import { normalizeOperand } from "./condition.ts";
import { getField, resolveKeyField, type BaseGridDef } from "./grid-def.ts";
import { SourceError } from "./problems.ts";
import { isValidFieldValue } from "./query-validate.ts";
import type { RowMove } from "./reorder.ts";

// A key is kept in the form Postgres prints it, so two spellings of one row are one row in every source.
export function normalizeRowKey(def: BaseGridDef, value: string): string {
  const field = getField(def, resolveKeyField(def));
  if (!field) {
    return value;
  }
  return field.type === "integer"
    ? BigInt(value).toString()
    : normalizeOperand(field, value);
}

function readKey(def: BaseGridDef, value: string): string | null {
  return isValidFieldValue(def, resolveKeyField(def), value)
    ? normalizeRowKey(def, value)
    : null;
}

// A moved row that cannot be a key is not found, and an anchor that cannot be one is gone, so every source refuses them as it refuses missing rows.
export function normalizeMoveId(def: BaseGridDef, id: string): string {
  const key = readKey(def, id);
  if (key === null) {
    throw new SourceError("unknown_row", { id });
  }
  return key;
}

export function normalizeRowMove(def: BaseGridDef, move: RowMove): RowMove {
  const anchorId = move.after ?? move.before;
  if (anchorId === null || anchorId === move.id) {
    throw new SourceError("invalid_value", { field: "id" });
  }
  const id = normalizeMoveId(def, move.id);
  const anchor = readKey(def, anchorId);
  if (anchor === null) {
    throw new SourceError("move_conflict");
  }
  if (anchor === id) {
    throw new SourceError("invalid_value", { field: "id" });
  }
  return {
    ...move,
    id,
    after: move.after === null ? null : anchor,
    before: move.after === null ? anchor : null,
  };
}
