import { compareCellValues, readCellValue } from "./cell-value.ts";
import { isCombineOr } from "./capabilities.ts";
import type { CompareOp, Condition, TextCondition } from "./condition.ts";
import {
  getField,
  holdsText,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import { resolveFilterType } from "./operators.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { listSearchMatches, type SearchMatch } from "./search.ts";
import { foldCase } from "./text-order.ts";

export type RowTest = (row: GridRow) => boolean;

type Truth = boolean | null;

type RowTruth = (row: GridRow) => Truth;

const COMPARE: Record<CompareOp, (order: number) => boolean> = {
  eq: (order) => order === 0,
  neq: (order) => order !== 0,
  gt: (order) => order > 0,
  gte: (order) => order >= 0,
  lt: (order) => order < 0,
  lte: (order) => order <= 0,
};

function matchesText(
  { before, after }: TextCondition,
  text: string,
  needle: string,
): boolean {
  if (before && after) {
    return text.includes(needle);
  }
  if (before) {
    return text.endsWith(needle);
  }
  return after ? text.startsWith(needle) : text === needle;
}

function readText(cell: GridValue | undefined): string | null {
  if (cell === null || cell === undefined || Array.isArray(cell)) {
    return null;
  }
  return String(cell);
}

function readList(cell: GridValue | undefined): string[] | null {
  return Array.isArray(cell) ? cell : null;
}

function isMissing(field: BaseFieldDef, cell: GridValue | undefined): boolean {
  return field.type === "array"
    ? readList(cell) === null
    : readCellValue(field, cell) === null;
}

function compileAll(parts: RowTruth[]): RowTruth {
  return (row) => {
    let truth: Truth = true;
    for (const part of parts) {
      const value = part(row);
      if (value === false) {
        return false;
      }
      if (value === null) {
        truth = null;
      }
    }
    return truth;
  };
}

function compileAny(parts: RowTruth[]): RowTruth {
  return (row) => {
    let truth: Truth = false;
    for (const part of parts) {
      const value = part(row);
      if (value === true) {
        return true;
      }
      if (value === null) {
        truth = null;
      }
    }
    return truth;
  };
}

function compileList(key: string, test: (list: string[]) => boolean): RowTruth {
  return (row) => {
    const list = readList(row[key]);
    return list === null ? null : test(list);
  };
}

function compile(
  fields: Map<string, BaseFieldDef>,
  condition: Condition,
): RowTruth {
  switch (condition.type) {
    case "and":
      return compileAll(
        condition.conditions.map((part) => compile(fields, part)),
      );
    case "or":
      return compileAny(
        condition.conditions.map((part) => compile(fields, part)),
      );
    case "not": {
      const inner = compile(fields, condition.condition);
      return (row) => {
        const value = inner(row);
        return value === null ? null : !value;
      };
    }
    case "compare": {
      const field = fields.get(condition.field);
      if (!field) {
        return () => null;
      }
      const target = readCellValue(field, condition.value);
      const test = COMPARE[condition.op];
      return (row) => {
        const value = readCellValue(field, row[field.key]);
        return value === null || target === null
          ? null
          : test(compareCellValues(value, target));
      };
    }
    case "null": {
      const field = fields.get(condition.field);
      if (!field) {
        return () => null;
      }
      return (row) => isMissing(field, row[field.key]);
    }
    case "empty":
      return compileList(condition.field, (list) => list.length === 0);
    case "in": {
      const field = fields.get(condition.field);
      if (!field) {
        return () => null;
      }
      const targets = condition.values.flatMap(
        (value) => readCellValue(field, value) ?? [],
      );
      return (row) => {
        const value = readCellValue(field, row[field.key]);
        return value === null
          ? null
          : targets.some((target) => compareCellValues(value, target) === 0);
      };
    }
    case "has_any": {
      const { values } = condition;
      return compileList(condition.field, (list) =>
        values.some((value) => list.includes(value)),
      );
    }
    case "has_all": {
      const { values } = condition;
      return compileList(condition.field, (list) =>
        values.every((value) => list.includes(value)),
      );
    }
    case "text": {
      const key = condition.field;
      const needle = foldCase(condition.value);
      return (row) => {
        const text = readText(row[key]);
        return text === null
          ? null
          : matchesText(condition, foldCase(text), needle);
      };
    }
    default: {
      const unknown: never = condition;
      throw new Error(`unknown condition ${JSON.stringify(unknown)}`);
    }
  }
}

export function createConditionTest(
  fields: BaseFieldDef[],
  condition: Condition,
): RowTest {
  const truth = compile(
    new Map(fields.map((field) => [field.key, field])),
    condition,
  );
  return (row) => truth(row) === true;
}

function isEmpty(field: BaseFieldDef, cell: GridValue | undefined): boolean {
  if (field.type === "array") {
    return readList(cell)?.length === 0;
  }
  return holdsText(field) && readCellValue(field, cell) === "";
}

function isFilled(field: BaseFieldDef, cell: GridValue | undefined): boolean {
  if (isMissing(field, cell)) {
    return false;
  }
  return field.type === "array" || holdsText(field)
    ? !isEmpty(field, cell)
    : true;
}

function isBlank(field: BaseFieldDef, cell: GridValue | undefined): boolean {
  return isMissing(field, cell) || isEmpty(field, cell);
}

// A negation keeps a missing value only on a field that may be blank: there "is not" means anything else, blank included.
function orMissing(
  field: BaseFieldDef,
  cell: GridValue | undefined,
  held: boolean,
): boolean {
  return held || (field.nullable === true && isMissing(field, cell));
}

function compareWith(
  field: BaseFieldDef,
  cell: GridValue | undefined,
  op: CompareOp,
  given: string,
): boolean {
  const value = readCellValue(field, cell);
  const target = readCellValue(field, given);
  return (
    value !== null &&
    target !== null &&
    COMPARE[op](compareCellValues(value, target))
  );
}

function holdsAnyOf(
  field: BaseFieldDef,
  cell: GridValue | undefined,
  values: string[],
): boolean | null {
  if (field.type === "array") {
    const list = readList(cell);
    return list === null ? null : values.some((value) => list.includes(value));
  }
  const value = readCellValue(field, cell);
  if (value === null) {
    return null;
  }
  return values.some((given) => {
    const target = readCellValue(field, given);
    return target !== null && compareCellValues(value, target) === 0;
  });
}

function listReal(values: (string | null)[]): string[] {
  return values.flatMap((value) => (value === null ? [] : [value]));
}

function matchesAnyOf(
  field: BaseFieldDef,
  cell: GridValue | undefined,
  values: (string | null)[],
): boolean {
  const real = listReal(values);
  const blankAsked = real.length < values.length;
  return (
    holdsAnyOf(field, cell, real) === true ||
    (blankAsked && isBlank(field, cell))
  );
}

// A missing value is outside the list only on a field that may be blank; excluding blank keeps a value only when the field's text or list is not empty.
function matchesNoneOf(
  field: BaseFieldDef,
  cell: GridValue | undefined,
  values: (string | null)[],
): boolean {
  const real = listReal(values);
  if (real.length === 0 && values.length > 0) {
    return isFilled(field, cell);
  }
  const outside = holdsAnyOf(field, cell, real) === false;
  if (real.length === values.length) {
    return orMissing(field, cell, outside);
  }
  return field.type === "array" || holdsText(field)
    ? outside && !isEmpty(field, cell)
    : outside;
}

const TEXT_TESTS = {
  contains: (text: string, needle: string) => text.includes(needle),
  starts_with: (text: string, needle: string) => text.startsWith(needle),
  ends_with: (text: string, needle: string) => text.endsWith(needle),
};

function matchesTextOp(
  cell: GridValue | undefined,
  match: keyof typeof TEXT_TESTS,
  given: string,
): boolean {
  const text = readText(cell);
  return (
    text !== null && TEXT_TESTS[match](foldCase(text), foldCase(given.trim()))
  );
}

function matchesValue(
  field: BaseFieldDef,
  cell: GridValue | undefined,
  op: CompareOp,
  given: string,
): boolean {
  const value = resolveFilterType(field) === "text" ? given.trim() : given;
  if (op === "neq") {
    return orMissing(field, cell, compareWith(field, cell, "neq", value));
  }
  if (resolveFilterType(field) === "text" && op !== "eq") {
    return false;
  }
  return compareWith(field, cell, op, value);
}

// An excluded range is the two sides outside it, each a plain comparison, so a missing value is outside only on a field that may be blank.
function matchesBetween(
  field: BaseFieldDef,
  cell: GridValue | undefined,
  filter: Extract<Filter, { min: string | null }>,
): boolean {
  if (resolveFilterType(field) === "text") {
    return false;
  }
  const { min, max } = filter;
  const outside = filter.op === "not_between";
  if (min !== null && min === max) {
    return outside
      ? orMissing(field, cell, compareWith(field, cell, "neq", min))
      : compareWith(field, cell, "eq", min);
  }
  const maxOpen = filter.maxOpen === true;
  if (!outside) {
    return (
      (min === null || compareWith(field, cell, "gte", min)) &&
      (max === null || compareWith(field, cell, maxOpen ? "lt" : "lte", max))
    );
  }
  const below = min !== null && compareWith(field, cell, "lt", min);
  const above =
    max !== null && compareWith(field, cell, maxOpen ? "gte" : "gt", max);
  return orMissing(field, cell, below || above);
}

// A period is resolved in the browser before any source sees it, so one that reaches a row matches nothing.
export function createFilterTest(field: BaseFieldDef, filter: Filter): RowTest {
  const key = field.key;
  switch (filter.op) {
    case "blank":
      return (row) => isBlank(field, row[key]);
    case "not_blank":
      return (row) => isFilled(field, row[key]);
    case "in":
      return (row) => matchesAnyOf(field, row[key], filter.values);
    case "none_of":
      return (row) => matchesNoneOf(field, row[key], filter.values);
    case "all_of": {
      const real = listReal(filter.values);
      return (row) => {
        const list = readList(row[key]);
        return list !== null && real.every((value) => list.includes(value));
      };
    }
    case "in_period":
      return () => false;
    case "contains":
    case "starts_with":
    case "ends_with": {
      const match = filter.op;
      return (row) => matchesTextOp(row[key], match, filter.value);
    }
    case "not_contains":
      return (row) =>
        orMissing(
          field,
          row[key],
          readText(row[key]) !== null &&
            !matchesTextOp(row[key], "contains", filter.value),
        );
    case "eq":
    case "neq":
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const op = filter.op;
      return (row) => matchesValue(field, row[key], op, filter.value);
    }
    case "between":
    case "not_between":
      return (row) => matchesBetween(field, row[key], filter);
    default: {
      const unknown: never = filter;
      throw new Error(`unknown filter ${JSON.stringify(unknown)}`);
    }
  }
}

function matchesSearchWord(matches: SearchMatch[]): RowTest {
  return (row) =>
    matches.some(({ field, op, value }) =>
      op === "eq"
        ? compareWith(field, row[field.key], "eq", value)
        : matchesTextOp(row[field.key], "contains", value),
    );
}

// Each search word must match at least one search field; a word no field can take matches no row.
export function createRowMatcher(def: BaseGridDef, query: QueryState): RowTest {
  const filters = query.filters.map((filter): RowTest => {
    const field = getField(def, filter.field);
    return field ? createFilterTest(field, filter) : () => false;
  });
  const words =
    query.search === null
      ? []
      : listSearchMatches(def, query.search).map(matchesSearchWord);
  const combineOr = isCombineOr(query);
  return (row) =>
    (combineOr
      ? filters.some((test) => test(row))
      : filters.every((test) => test(row))) && words.every((test) => test(row));
}

export function createRowMatch(
  def: BaseGridDef,
): (query: QueryState, row: GridRow) => boolean {
  const matchers = new WeakMap<QueryState, RowTest>();
  return (query, row) => {
    let matcher = matchers.get(query);
    if (!matcher) {
      matcher = createRowMatcher(def, query);
      matchers.set(query, matcher);
    }
    return matcher(row);
  };
}

export function matchesFilter(
  field: BaseFieldDef,
  filter: Filter,
  cell: GridValue | undefined,
): boolean {
  return createFilterTest(field, filter)({ [field.key]: cell ?? null });
}

export function listKeptValues(
  field: BaseFieldDef,
  filters: Filter[],
  values: string[],
): string[] {
  const tests = filters.map((filter) => createFilterTest(field, filter));
  // A list field's value is tested as a row holding that one value.
  const cell = (value: string) => (field.type === "array" ? [value] : value);
  return values.filter((value) =>
    tests.every((test) => test({ [field.key]: cell(value) })),
  );
}
