import { isGroupField } from "@kikstart/filter-grid";
import type { SqlGridDef } from "@kikstart/filter-grid-sql";

// A probe def offers every field as a filter and a sort, and every field that can group as a group, so the SQL source's own checks are what a test exercises.
export function offerAll(def: SqlGridDef): SqlGridDef {
  const keys = def.fields.map((field) => field.key);
  const groups = def.fields.filter(isGroupField).map((field) => field.key);
  return { ...def, filters: keys, sorts: keys, groups };
}
