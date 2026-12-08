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
import { isListField, listFieldOps, resolveFilterType } from "./operators.ts";
import {
  getPeriodKey,
  isBuiltInPeriod,
  isPeriodKey,
  isPeriodUnit,
  type PeriodDef,
} from "./periods.ts";
import { isValidDay } from "./query-validate.ts";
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

function listFilterDefs(def: BaseGridDef): FilterDef[] {
  return (def.filters ?? []).flatMap((entry) =>
    typeof entry === "string" ? [] : [entry],
  );
}

function toFilterProblem(
  def: BaseGridDef,
  code: string,
  filter: FilterDef,
  params: Record<string, string> = {},
): Problem {
  return { code, params: { grid: def.id, field: filter.field, ...params } };
}

// A filter offers only operators its field's filter type takes, each once, and starts on one of them.
function validateFilterOperators(
  def: BaseGridDef,
  filter: FilterDef,
  field: BaseFieldDef,
): Problem | null {
  const { operators, operator } = filter;
  if (operators === undefined) {
    return null;
  }
  const own = listFieldOps(field);
  const stray =
    operators.find((op) => !own.includes(op)) ?? findRepeatedKey(operators);
  if (stray !== undefined || operators.length === 0) {
    return toFilterProblem(def, "invalid_filter_operators", filter, {
      op: stray ?? "",
    });
  }
  const control = filter.control ? CONTROL_OPS[filter.control] : undefined;
  if (control !== undefined && !operators.includes(control)) {
    return toFilterProblem(def, "invalid_filter_operators", filter, {
      op: control,
    });
  }
  if (operator !== undefined && !operators.includes(operator)) {
    return toFilterProblem(def, "invalid_filter_operator", filter, {
      op: operator,
    });
  }
  return null;
}

function isDayText(value: unknown): value is string {
  return typeof value === "string" && isValidDay(value);
}

function validatePeriod(entry: PeriodDef): string | null {
  if (typeof entry === "string") {
    return isBuiltInPeriod(entry) ? null : "unknown_period";
  }
  if (!isPeriodKey(entry.key)) {
    return "invalid_period_key";
  }
  if (isBuiltInPeriod(entry.key)) {
    return "built_in_period_key";
  }
  if ("first" in entry) {
    if (!isDayText(entry.first) || !isDayText(entry.last)) {
      return "invalid_period_date";
    }
    return entry.first <= entry.last ? null : "invalid_period_order";
  }
  if (!isPeriodUnit(entry.unit)) {
    return "invalid_period_unit";
  }
  const whole =
    Number.isSafeInteger(entry.from) &&
    Number.isSafeInteger(entry.to) &&
    entry.from <= entry.to &&
    (entry.untilToday !== true || entry.from <= 0);
  return whole ? null : "invalid_period_bounds";
}

// A date filter's periods are each a built-in, a run of whole units or two calendar days in order, under a key no other period of the filter has.
function validateFilterPeriods(
  def: BaseGridDef,
  filter: FilterDef,
  field: BaseFieldDef,
): Problem | null {
  const { periods } = filter;
  if (periods === undefined) {
    return null;
  }
  if (resolveFilterType(field) !== "date") {
    return toFilterProblem(def, "invalid_period_field", filter);
  }
  if (periods.length === 0) {
    return toFilterProblem(def, "no_periods", filter);
  }
  for (const entry of periods) {
    const code = validatePeriod(entry);
    if (code) {
      return toFilterProblem(def, code, filter, {
        period: getPeriodKey(entry),
      });
    }
  }
  const repeated = findRepeatedKey(periods.map(getPeriodKey));
  return repeated === undefined
    ? null
    : toFilterProblem(def, "repeated_period", filter, { period: repeated });
}

function validateFilterDefs(def: BaseGridDef): Problem | null {
  for (const filter of listFilterDefs(def)) {
    const field = getField(def, filter.field);
    const problem = field
      ? (validateFilterOperators(def, filter, field) ??
        validateFilterPeriods(def, filter, field))
      : null;
    if (problem) {
      return problem;
    }
  }
  return null;
}

function isValidYearStart(value: number | undefined): boolean {
  return (
    value === undefined ||
    (Number.isInteger(value) && value >= 1 && value <= 12)
  );
}

// Every source checks its def here once, when it is made: each field key against the one rule, then the search fields, whose every word a source matches against one field at a time, by contains on text and by equality on a number, then the group fields, then the panel's fields, then each filter's control, operators and periods, then the year's start, then the preset views.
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
  const filtered = validateFilterDefs(def);
  if (filtered) {
    return filtered;
  }
  if (!isValidYearStart(def.yearStart)) {
    return { code: "invalid_year_start", params: { grid: def.id } };
  }
  return validatePresetViews(def);
}
