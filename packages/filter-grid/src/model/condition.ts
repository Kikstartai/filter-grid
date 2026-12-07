import { isCombineOr } from "./capabilities.ts";
import {
  getField,
  holdsText,
  type BaseFieldDef,
  type BaseGridDef,
} from "./grid-def.ts";
import { resolveFilterType } from "./operators.ts";
import {
  decodeCursor,
  isCursorValue,
  listOrderKeys,
  type CursorValue,
} from "./paging.ts";
import { SourceError } from "./problems.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { listSearchMatches, type SearchMatch } from "./search.ts";

export type CompareOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte";

export type TextMatch = "contains" | "starts_with" | "ends_with";

// A condition reads as SQL does: a test of a missing value is unknown rather than false, not of unknown is unknown, and a row is kept only when its condition is true.
export type Condition =
  | AndCondition
  | OrCondition
  | NotCondition
  | CompareCondition
  | RowCondition
  | NullCondition
  | EmptyCondition
  | InCondition
  | HasAnyCondition
  | HasAllCondition
  | TextCondition;

// Every condition holds; with none, true.
export interface AndCondition {
  type: "and";
  conditions: Condition[];
}

// At least one condition holds; with none, false.
export interface OrCondition {
  type: "or";
  conditions: Condition[];
}

export interface NotCondition {
  type: "not";
  condition: Condition;
}

// The field's value compared with one value of the field's type.
export interface CompareCondition {
  type: "compare";
  field: string;
  op: CompareOp;
  value: string;
}

// The fields' values, read left to right, come after (gt) or before (lt) the values.
export interface RowCondition {
  type: "row";
  fields: string[];
  op: "gt" | "lt";
  values: string[];
}

// The field holds no value.
export interface NullCondition {
  type: "null";
  field: string;
}

// The list field holds a list with no items.
export interface EmptyCondition {
  type: "empty";
  field: string;
}

// The field's value equals one of the values.
export interface InCondition {
  type: "in";
  field: string;
  values: string[];
}

// The list field holds at least one of the values.
export interface HasAnyCondition {
  type: "has_any";
  field: string;
  values: string[];
}

// The list field holds every one of the values.
export interface HasAllCondition {
  type: "has_all";
  field: string;
  values: string[];
}

// The field's text holds the value as literal text, ignoring case by foldCase; before and after say whether other text may stand on that side.
export interface TextCondition {
  type: "text";
  field: string;
  value: string;
  before: boolean;
  after: boolean;
}

const TEXT_SIDES: Record<TextMatch, Pick<TextCondition, "before" | "after">> = {
  contains: { before: true, after: true },
  starts_with: { before: false, after: true },
  ends_with: { before: true, after: false },
};

export function toTextCondition(
  field: string,
  match: TextMatch,
  value: string,
): TextCondition {
  return { type: "text", field, value, ...TEXT_SIDES[match] };
}

// A Postgres LIKE pattern reads a backslash, % and _ as its own syntax, so a literal text escapes each with the default escape, a backslash.
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export interface FilterBounds {
  min: string | null;
  max: string | null;
  minOpen: boolean;
  maxOpen: boolean;
  outside: boolean;
}

export const MATCH_NONE: OrCondition = { type: "or", conditions: [] };

function bounds(
  min: string | null,
  max: string | null,
  patch: Partial<FilterBounds> = {},
): FilterBounds {
  return { min, max, minOpen: false, maxOpen: false, outside: false, ...patch };
}

export function toFilterBounds(filter: Filter): FilterBounds | null {
  switch (filter.op) {
    case "eq":
    case "neq":
      return bounds(filter.value, filter.value, {
        outside: filter.op === "neq",
      });
    case "gt":
      return bounds(filter.value, null, { minOpen: true });
    case "gte":
      return bounds(filter.value, null);
    case "lt":
      return bounds(null, filter.value, { maxOpen: true });
    case "lte":
      return bounds(null, filter.value);
    case "between":
    case "not_between":
      return bounds(filter.min, filter.max, {
        maxOpen: filter.maxOpen === true,
        outside: filter.op === "not_between",
      });
    default:
      return null;
  }
}

export function isPointBounds(value: FilterBounds): boolean {
  return value.min !== null && value.min === value.max;
}

export function all(conditions: Condition[]): Condition {
  const flat = conditions.flatMap((condition) =>
    condition.type === "and" ? condition.conditions : [condition],
  );
  return flat.length === 1 ? flat[0] : { type: "and", conditions: flat };
}

function any(conditions: Condition[]): Condition {
  const flat = conditions.flatMap((condition) =>
    condition.type === "or" ? condition.conditions : [condition],
  );
  return flat.length === 1 ? flat[0] : { type: "or", conditions: flat };
}

function not(condition: Condition): Condition {
  return { type: "not", condition };
}

function compare(field: string, op: CompareOp, value: string): Condition {
  return { type: "compare", field, op, value };
}

function missing(field: BaseFieldDef): Condition {
  return { type: "null", field: field.key };
}

function emptyOf(field: BaseFieldDef): Condition | null {
  if (field.type === "array") {
    return { type: "empty", field: field.key };
  }
  return holdsText(field) ? compare(field.key, "eq", "") : null;
}

function notEmptyOf(field: BaseFieldDef): Condition | null {
  if (field.type === "array") {
    return not({ type: "empty", field: field.key });
  }
  return holdsText(field) ? compare(field.key, "neq", "") : null;
}

function blankOf(field: BaseFieldDef): Condition {
  const empty = emptyOf(field);
  return empty ? any([missing(field), empty]) : missing(field);
}

function filledOf(field: BaseFieldDef): Condition {
  const notEmpty = notEmptyOf(field);
  return notEmpty ? all([not(missing(field)), notEmpty]) : not(missing(field));
}

// A negation keeps a missing value only on a field that may be blank: there "is not" means anything else, blank included.
function orMissing(field: BaseFieldDef, condition: Condition): Condition {
  return field.nullable ? any([condition, missing(field)]) : condition;
}

function listReal(values: (string | null)[]): string[] {
  return values.flatMap((value) => (value === null ? [] : [value]));
}

function matchAny(field: BaseFieldDef, values: string[]): Condition {
  return field.type === "array"
    ? { type: "has_any", field: field.key, values }
    : { type: "in", field: field.key, values };
}

function anyOf(field: BaseFieldDef, values: (string | null)[]): Condition {
  const real = listReal(values);
  if (values.length === 0) {
    return MATCH_NONE;
  }
  if (real.length === 0) {
    return blankOf(field);
  }
  const matched = matchAny(field, real);
  return real.length < values.length ? any([matched, blankOf(field)]) : matched;
}

// Unknown already drops a missing value, so excluding blank adds only the empty text or list.
function noneOf(field: BaseFieldDef, values: (string | null)[]): Condition {
  const real = listReal(values);
  if (real.length === 0 && values.length > 0) {
    return filledOf(field);
  }
  const outside = not(matchAny(field, real));
  if (real.length === values.length) {
    return orMissing(field, outside);
  }
  const notEmpty = notEmptyOf(field);
  return notEmpty ? all([outside, notEmpty]) : outside;
}

// An excluded range is the two sides outside it, never a negation, so each side stays a plain comparison.
function boundsOf(field: BaseFieldDef, range: FilterBounds): Condition {
  const key = field.key;
  if (isPointBounds(range) && range.min !== null) {
    return range.outside
      ? orMissing(field, compare(key, "neq", range.min))
      : compare(key, "eq", range.min);
  }
  const { outside } = range;
  const sides: Condition[] = [];
  if (range.min !== null) {
    const inside = range.minOpen ? "gt" : "gte";
    const beyond = range.minOpen ? "lte" : "lt";
    sides.push(compare(key, outside ? beyond : inside, range.min));
  }
  if (range.max !== null) {
    const inside = range.maxOpen ? "lt" : "lte";
    const beyond = range.maxOpen ? "gte" : "gt";
    sides.push(compare(key, outside ? beyond : inside, range.max));
  }
  return outside ? orMissing(field, any(sides)) : all(sides);
}

function textOf(field: BaseFieldDef, op: string, raw: string): Condition {
  const key = field.key;
  const value = raw.trim();
  switch (op) {
    case "eq":
      return compare(key, "eq", value);
    case "neq":
      return orMissing(field, compare(key, "neq", value));
    case "contains":
    case "starts_with":
    case "ends_with":
      return toTextCondition(key, op, value);
    case "not_contains":
      return orMissing(field, not(toTextCondition(key, "contains", value)));
    default:
      return MATCH_NONE;
  }
}

// A UUID has one canonical spelling, lowercase (RFC 9562), so every source compares that one.
export function normalizeOperand(field: BaseFieldDef, value: string): string {
  return field.type === "id" ? value.toLowerCase() : value;
}

function normalizeFilter(field: BaseFieldDef, filter: Filter): Filter {
  if (field.type !== "id") {
    return filter;
  }
  if ("values" in filter) {
    return {
      ...filter,
      values: filter.values.map((value) =>
        value === null ? null : normalizeOperand(field, value),
      ),
    };
  }
  return "value" in filter
    ? { ...filter, value: normalizeOperand(field, filter.value) }
    : filter;
}

// A period is resolved in the browser before any source sees it, and an operator the field's filter type does not take matches nothing.
export function buildFilterCondition(
  field: BaseFieldDef,
  given: Filter,
): Condition {
  const filter = normalizeFilter(field, given);
  switch (filter.op) {
    case "blank":
      return blankOf(field);
    case "not_blank":
      return filledOf(field);
    case "in":
      return anyOf(field, filter.values);
    case "none_of":
      return noneOf(field, filter.values);
    case "all_of":
      return {
        type: "has_all",
        field: field.key,
        values: listReal(filter.values),
      };
    case "in_period":
      return MATCH_NONE;
    case "contains":
    case "not_contains":
    case "starts_with":
    case "ends_with":
      return textOf(field, filter.op, filter.value);
    default: {
      if (resolveFilterType(field) === "text") {
        return "value" in filter
          ? textOf(field, filter.op, filter.value)
          : MATCH_NONE;
      }
      const range = toFilterBounds(filter);
      return range ? boundsOf(field, range) : MATCH_NONE;
    }
  }
}

// An option row has two columns: value, one value of the field in its own type, and label, the lookup's or a declared option's text or, otherwise, the value again.
export function listOptionFields(field: BaseFieldDef): BaseFieldDef[] {
  const valueType = field.type === "array" ? "enum" : field.type;
  const labelType = field.lookup || field.options ? "text" : valueType;
  return [
    { ...field, key: "value", type: valueType, nullable: true },
    { key: "label", label: "label", type: labelType, nullable: true },
  ];
}

// An option row is kept when its value and label are not blank and it is one of the values asked for, or its label holds the typed text; a field with no lookup label is its own label.
export function buildOptionCondition(
  field: BaseFieldDef,
  values: string[] | null,
  match: string | null,
): Condition {
  const [value, label] = listOptionFields(field);
  const parts = [filledOf(value), filledOf(label)];
  if (values !== null) {
    const asked = values.map((item) => normalizeOperand(field, item));
    parts.push({ type: "in", field: value.key, values: asked });
  }
  if (match !== null) {
    parts.push(toTextCondition(label.key, "contains", match));
  }
  return all(parts);
}

function toSearchCondition({ field, op, value }: SearchMatch): Condition {
  return op === "eq"
    ? compare(field.key, "eq", value)
    : toTextCondition(field.key, "contains", value);
}

// Each search word must match at least one search field; a word no field can take matches no row.
export function buildQueryCondition(
  def: BaseGridDef,
  query: QueryState,
): Condition {
  const filters = query.filters.map((filter) => {
    const field = getField(def, filter.field);
    return field ? buildFilterCondition(field, filter) : MATCH_NONE;
  });
  const words =
    query.search === null
      ? []
      : listSearchMatches(def, query.search).map((matches) =>
          any(matches.map(toSearchCondition)),
        );
  return all([...(isCombineOr(query) ? [any(filters)] : filters), ...words]);
}

interface KeysetStep {
  field: BaseFieldDef;
  op: "gt" | "lt";
  value: CursorValue;
}

// Ascending puts blanks last and descending puts them first, so past a value ascending lies every blank, and past a blank descending lies every value.
function stepBeyond({ field, op, value }: KeysetStep): Condition {
  if (value === null) {
    return op === "gt" ? MATCH_NONE : not(missing(field));
  }
  const beyond = compare(field.key, op, value);
  return op === "gt" && field.nullable ? any([beyond, missing(field)]) : beyond;
}

function stepEqual({ field, value }: KeysetStep): Condition {
  return value === null ? missing(field) : compare(field.key, "eq", value);
}

// Past the cursor means past it on the first key, or equal there and past it on the rest, nested to the last key.
function spellAfter(steps: KeysetStep[]): Condition {
  const [step, ...rest] = steps;
  const beyond = stepBeyond(step);
  if (rest.length === 0) {
    return beyond;
  }
  return any([beyond, all([stepEqual(step), spellAfter(rest)])]);
}

export function expandRow(row: RowCondition): Condition {
  const spell = (at: number): Condition => {
    const beyond = compare(row.fields[at], row.op, row.values[at]);
    if (at === row.fields.length - 1) {
      return beyond;
    }
    return any([
      beyond,
      all([compare(row.fields[at], "eq", row.values[at]), spell(at + 1)]),
    ]);
  };
  return spell(0);
}

// Keys that all run one way and are never blank compare as a row, which an index reads as one range; otherwise they are spelled out, behind a bound on a first key that is never blank, which lets its index still start at the cursor.
export function buildKeysetCondition(
  def: BaseGridDef,
  query: QueryState,
): Condition | null {
  if (!query.cursor) {
    return null;
  }
  const keys = listOrderKeys(def, query);
  const values = decodeCursor(query.cursor);
  if (
    values === null ||
    values.length !== keys.length ||
    !keys.every((key, at) => isCursorValue(def, key.field, values[at]))
  ) {
    throw new SourceError("invalid_cursor");
  }
  const steps = keys.map((key, at): KeysetStep => {
    const value = values[at];
    return {
      field: key.field,
      op: key.direction === "asc" ? "gt" : "lt",
      value: value === null ? null : normalizeOperand(key.field, value),
    };
  });
  const [first] = steps;
  const filled = steps.every((step) => !step.field.nullable);
  if (filled && steps.every((step) => step.op === first.op)) {
    return {
      type: "row",
      fields: steps.map((step) => step.field.key),
      op: first.op,
      values: steps.map((step) => String(step.value)),
    };
  }
  if (first.value === null || first.field.nullable) {
    return spellAfter(steps);
  }
  return all([
    compare(first.field.key, first.op === "gt" ? "gte" : "lte", first.value),
    spellAfter(steps),
  ]);
}
