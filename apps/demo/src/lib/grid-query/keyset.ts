import {
  MATCH_NONE,
  normalizeOperand,
  SourceError,
  type BaseFieldDef,
  type BaseGridDef,
  type CompareOp,
  type Condition,
  type QueryState,
} from "@kikstart/filter-grid";
import {
  decodeCursor,
  isCursorValue,
  listOrderKeys,
  type CursorValue,
} from "./paging";

// The fields' values, read left to right, come after (gt) or before (lt) the values.
export interface RowCondition {
  type: "row";
  fields: string[];
  op: "gt" | "lt";
  values: string[];
}

export type ReadCondition = Condition | RowCondition;

// A Postgres LIKE pattern reads a backslash, % and _ as its own syntax, so a literal text escapes each with the default escape, a backslash.
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function all(conditions: Condition[]): Condition {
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

function compare(field: string, op: CompareOp, value: string): Condition {
  return { type: "compare", field, op, value };
}

function missing(field: BaseFieldDef): Condition {
  return { type: "null", field: field.key };
}

interface KeysetStep {
  field: BaseFieldDef;
  op: "gt" | "lt";
  value: CursorValue;
}

// Ascending puts blanks last and descending puts them first, so past a value ascending lies every blank, and past a blank descending lies every value.
function stepBeyond({ field, op, value }: KeysetStep): Condition {
  if (value === null) {
    return op === "gt"
      ? MATCH_NONE
      : { type: "not", condition: missing(field) };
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
): ReadCondition | null {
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
