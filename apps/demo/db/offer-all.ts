import { isGroupField, type BaseGridDef } from "@kikstart/filter-grid";

// A probe def offers every field as a filter and a sort, and every field that can group as a group, so the Drizzle builders' own checks are what a test exercises.
export function offerAll<D extends BaseGridDef>(def: D): D {
  const keys = def.fields.map((field) => field.key);
  const groups = def.fields.filter(isGroupField).map((field) => field.key);
  return { ...def, filters: keys, sorts: keys, groups };
}
