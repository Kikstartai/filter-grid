import { isGroupField } from "./capabilities.ts";
import {
  CONTROL_OPS,
  getField,
  hasFixedValues,
  isFieldKey,
  listSearchFields,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldType,
  type FilterControl,
  type FilterDef,
} from "./grid-def.ts";
import { isListField, resolveFilterType } from "./operators.ts";
import { validatePresetViews } from "./preset-views.ts";
import type { Problem } from "./problems.ts";

const SEARCH_TYPES: FieldType[] = [
  "text",
  "enum",
  "integer",
  "decimal",
  "money",
];

function isSearchField(field: BaseFieldDef): boolean {
  return SEARCH_TYPES.includes(field.type);
}

function findInvalidKey(
  def: BaseGridDef,
  keys: string[],
  isValid: (field: BaseFieldDef) => boolean,
): string | undefined {
  return keys.find((key) => {
    const field = getField(def, key);
    return !field || !isValid(field);
  });
}

function findRepeatedKey(keys: string[]): string | undefined {
  const seen = new Set<string>();
  return keys.find((key) => seen.size === seen.add(key).size);
}

function toFieldProblem(
  def: BaseGridDef,
  code: string,
  field: string,
): Problem {
  return { code, params: { grid: def.id, field } };
}

function isFiniteNumber(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidSlider(filter: FilterDef): boolean {
  const { min, max, step } = filter;
  return (
    isFiniteNumber(min) &&
    isFiniteNumber(max) &&
    min < max &&
    (step === undefined || (isFiniteNumber(step) && step > 0))
  );
}

const CONTROL_FITS: Record<
  FilterControl,
  (field: BaseFieldDef, filter: FilterDef) => boolean
> = {
  text: (field) => resolveFilterType(field) === "text",
  number: (field) => resolveFilterType(field) === "number",
  date: (field) => resolveFilterType(field) === "date",
  select: isListField,
  combobox: isListField,
  slider: (field, filter) =>
    resolveFilterType(field) === "number" && isValidSlider(filter),
  toggle: (field) => isListField(field) && hasFixedValues(field),
  switch: (field) => field.type === "boolean",
};

// A control draws one filter type's value, so a def that gives it a field of another type, a slider no bounds, or a fixed-operator control another operator, would draw a control that cannot write its filter.
function findInvalidControl(def: BaseGridDef): FilterDef | undefined {
  return (def.filters ?? []).find((entry): entry is FilterDef => {
    if (typeof entry === "string" || entry.control === undefined) {
      return false;
    }
    const field = getField(def, entry.field);
    const fixed = CONTROL_OPS[entry.control];
    return (
      field !== null &&
      (!CONTROL_FITS[entry.control](field, entry) ||
        (fixed !== undefined &&
          entry.operator !== undefined &&
          entry.operator !== fixed))
    );
  });
}

// Every source checks its def here once, when it is made: each field key against the one rule, then the search fields, whose every word a source matches against one field at a time, by contains on text and by equality on a number, then the group fields, then the panel's fields, then each filter's control, then the preset views.
export function validateGridDef(def: BaseGridDef): Problem | null {
  const named = def.fields.find((field) => !isFieldKey(field.key));
  if (named) {
    return toFieldProblem(def, "invalid_field_key", named.key);
  }
  const unsearchable = findInvalidKey(
    def,
    listSearchFields(def),
    isSearchField,
  );
  if (unsearchable !== undefined) {
    return toFieldProblem(def, "invalid_search_field", unsearchable);
  }
  const groups = def.groups ?? [];
  const ungroupable =
    findInvalidKey(def, groups, isGroupField) ?? findRepeatedKey(groups);
  if (ungroupable !== undefined) {
    return toFieldProblem(def, "invalid_group_field", ungroupable);
  }
  const shown = (def.panel ?? []).flatMap((section) => section.fields);
  const unshown =
    findInvalidKey(def, shown, () => true) ?? findRepeatedKey(shown);
  if (unshown !== undefined) {
    return toFieldProblem(def, "invalid_panel_field", unshown);
  }
  const misdrawn = findInvalidControl(def);
  if (misdrawn !== undefined) {
    return {
      code: "invalid_filter_control",
      params: {
        grid: def.id,
        field: misdrawn.field,
        control: misdrawn.control ?? "",
      },
    };
  }
  return validatePresetViews(def);
}
