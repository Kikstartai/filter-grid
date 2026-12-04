import type { SqlGridDef } from "@kikstart/filter-grid-sql";

// A probe def offers every field as a filter and a sort, so the SQL source's own checks are what a test exercises.
export function offerAll(def: SqlGridDef): SqlGridDef {
  const fields = def.fields.map((field) => ({ ...field, sortable: true }));
  return { ...def, fields, filters: fields.map((field) => field.key) };
}
