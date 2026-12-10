import type { Condition } from "./condition.ts";
import { resolveKeyField, type BaseGridDef } from "./grid-def.ts";
import { getMoveKeyType, getRowKey } from "./move-check.ts";
import { SourceError } from "./problems.ts";

export interface RowQuery {
  where: Condition;
}

const NO_ROW: Condition = { type: "or", conditions: [] };

// A key that cannot name a row matches none, so a hand-typed link reads as not found rather than as a refusal.
export function buildRowQuery(def: BaseGridDef, key: string): RowQuery {
  if (getMoveKeyType(def) === null) {
    throw new SourceError("unsupported", { feature: "getRow" });
  }
  const value = getRowKey(def, key);
  if (value === null) {
    return { where: NO_ROW };
  }
  return {
    where: {
      type: "compare",
      field: resolveKeyField(def),
      op: "eq",
      value,
    },
  };
}
