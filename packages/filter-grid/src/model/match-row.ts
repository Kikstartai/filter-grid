import {
  buildFilterCondition,
  buildQueryCondition,
  expandRow,
  holdsText,
  type CompareOp,
  type Condition,
  type TextMatch,
} from "./condition.ts";
import {
  isDateType,
  isNumberType,
  listReadFields,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import type { Filter, QueryState } from "./query-state.ts";

export type RowTest = (row: GridRow) => boolean;

type Truth = boolean | null;

type RowTruth = (row: GridRow) => Truth;

type Comparable = string | number;

const COMPARE: Record<CompareOp, (a: Comparable, b: Comparable) => boolean> = {
  eq: (a, b) => a === b,
  neq: (a, b) => a !== b,
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
};

const TEXT_MATCH: Record<TextMatch, (text: string, needle: string) => boolean> =
  {
    contains: (text, needle) => text.includes(needle),
    starts_with: (text, needle) => text.startsWith(needle),
    ends_with: (text, needle) => text.endsWith(needle),
  };

function readText(cell: GridValue | undefined): string | null {
  if (cell === null || cell === undefined || Array.isArray(cell)) {
    return null;
  }
  return String(cell);
}

function readList(cell: GridValue | undefined): string[] | null {
  return Array.isArray(cell) ? cell : null;
}

// A row in the browser is loose data, so an empty text in a field of another type, or a value that does not read as its number or instant, is read as no value.
function readValue(
  field: BaseFieldDef,
  cell: GridValue | undefined,
): Comparable | null {
  const text = readText(cell);
  if (text === null || (text === "" && !holdsText(field))) {
    return null;
  }
  if (isNumberType(field.type) || isDateType(field.type)) {
    const read = isNumberType(field.type) ? Number(text) : Date.parse(text);
    return Number.isNaN(read) ? null : read;
  }
  return text;
}

function isMissing(field: BaseFieldDef, cell: GridValue | undefined): boolean {
  return field.type === "array"
    ? readList(cell) === null
    : readValue(field, cell) === null;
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
      const target = readValue(field, condition.value);
      const test = COMPARE[condition.op];
      return (row) => {
        const value = readValue(field, row[field.key]);
        return value === null || target === null ? null : test(value, target);
      };
    }
    case "row":
      return compile(fields, expandRow(condition));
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
      const targets = condition.values.map((value) => readValue(field, value));
      return (row) => {
        const value = readValue(field, row[field.key]);
        return value === null ? null : targets.includes(value);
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
      const needle = condition.value.toLowerCase();
      const test = TEXT_MATCH[condition.match];
      return (row) => {
        const text = readText(row[key]);
        return text === null ? null : test(text.toLowerCase(), needle);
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

export function createRowMatcher(def: BaseGridDef, query: QueryState): RowTest {
  return createConditionTest(
    listReadFields(def),
    buildQueryCondition(def, query),
  );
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
  return createConditionTest(
    [field],
    buildFilterCondition(field, filter),
  )({
    [field.key]: cell ?? null,
  });
}

export function listKeptValues(
  field: BaseFieldDef,
  filters: Filter[],
  values: string[],
): string[] {
  const tests = filters.map((filter) =>
    createConditionTest([field], buildFilterCondition(field, filter)),
  );
  return values.filter((value) =>
    tests.every((test) => test({ [field.key]: value })),
  );
}
