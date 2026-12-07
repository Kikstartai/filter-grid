import { compareCellValues, readCellValue } from "./cell-value.ts";
import {
  buildFilterCondition,
  buildQueryCondition,
  expandRow,
  type CompareOp,
  type Condition,
  type TextCondition,
} from "./condition.ts";
import {
  listReadFields,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import type { Filter, QueryState } from "./query-state.ts";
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
  // A list field's value is tested as a row holding that one value.
  const cell = (value: string) => (field.type === "array" ? [value] : value);
  return values.filter((value) =>
    tests.every((test) => test({ [field.key]: cell(value) })),
  );
}
