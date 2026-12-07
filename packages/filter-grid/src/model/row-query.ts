import type { Condition } from "./condition.ts";
import { getField, resolveKeyField, type BaseGridDef } from "./grid-def.ts";
import { isMoveKey, normalizeRowKey } from "./move-check.ts";
import { SourceError } from "./problems.ts";

export interface RowQuery {
  where: Condition;
}

const ROW_KEY_TYPES = new Set(["id", "integer", "text"]);

const NO_ROW: Condition = { type: "or", conditions: [] };

// A key that cannot name a row matches none, so a hand-typed link reads as not found rather than as a refusal.
export function buildRowQuery(def: BaseGridDef, key: string): RowQuery {
  const field = getField(def, resolveKeyField(def));
  if (!field || !ROW_KEY_TYPES.has(field.type)) {
    throw new SourceError("unsupported", { feature: "row" });
  }
  if (!isMoveKey(def, key)) {
    return { where: NO_ROW };
  }
  return {
    where: {
      type: "compare",
      field: field.key,
      op: "eq",
      value: normalizeRowKey(def, key),
    },
  };
}
