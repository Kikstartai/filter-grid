import {
  getField,
  resolveFilterType,
  type BaseFieldDef,
  type BaseGridDef,
  type FilterDef,
} from "@kikstart/filter-grid";

interface Marks {
  sortable: string[] | "all";
  filterable: string[];
}

// The demo's grids mark their header menus in one place: which columns sort and which open a filter.
export function markFields(
  fields: BaseFieldDef[],
  marks: Marks,
): BaseFieldDef[] {
  return fields.map((field) => ({
    ...field,
    sortable: marks.sortable === "all" || marks.sortable.includes(field.key),
    filterable: marks.filterable.includes(field.key),
  }));
}

export function listFieldFilters(
  def: BaseGridDef,
  keys: string[],
): FilterDef[] {
  return keys.flatMap((key) => {
    const field = getField(def, key);
    return field
      ? [{ name: key, type: resolveFilterType(field), label: field.label }]
      : [];
  });
}
