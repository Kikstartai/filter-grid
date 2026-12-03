import {
  getField,
  resolveFilterType,
  type BaseGridDef,
  type FilterDef,
} from "@kikstart/filter-grid";

export function toFilterDefs(def: BaseGridDef, keys: string[]): FilterDef[] {
  return keys.flatMap((key) => {
    const field = getField(def, key);
    return field
      ? [{ name: key, type: resolveFilterType(field), label: field.label }]
      : [];
  });
}
