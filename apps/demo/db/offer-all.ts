import type { SqlGridDef } from "@kikstart/filter-grid-sql";

// A probe def offers every field as a filter and a sort, so the SQL source's own checks are what a test exercises.
export function offerAll(def: SqlGridDef): SqlGridDef {
  const keys = def.fields.map((field) => field.key);
  return { ...def, filters: keys, sorts: keys };
}
