import {
  listOrderKeys,
  type BaseFieldDef,
  type BaseGridDef,
  type CursorValue,
  type QueryState,
} from "@kikstart/filter-grid";
import {
  and,
  asc,
  desc,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

import {
  MATCH_NONE,
  param,
  requireColumn,
  type GridColumns,
} from "./columns.ts";
import { compare } from "./filters.ts";
import { decodeCursor } from "./page.ts";

// The sort columns, then the row key in the first sort's direction; ascending puts blanks last and descending first, the SQL default, so one index serves both ways.
export function buildSorts(
  def: BaseGridDef,
  columns: GridColumns,
  query: QueryState,
): SQL[] {
  return listOrderKeys(def, query).map(({ field, direction }) => {
    const column = requireColumn(columns, field.key);
    return direction === "asc" ? asc(column) : desc(column);
  });
}

interface KeysetStep {
  column: PgColumn;
  field: BaseFieldDef;
  op: "gt" | "lt";
  value: CursorValue;
}

// Past a value ascending lies every blank, and past a blank descending lies every value.
function stepBeyond({ column, field, op, value }: KeysetStep): SQL {
  if (value === null) {
    return op === "gt" ? MATCH_NONE : isNotNull(column);
  }
  const beyond = compare(column, field, op, value);
  return op === "gt" && field.nullable
    ? (or(beyond, isNull(column)) as SQL)
    : beyond;
}

function stepEqual({ column, field, value }: KeysetStep): SQL {
  return value === null ? isNull(column) : compare(column, field, "eq", value);
}

// Past the cursor means past it on the first key, or equal there and past it on the rest, nested to the last key.
function spellAfter(steps: KeysetStep[]): SQL {
  const [step, ...rest] = steps;
  const beyond = stepBeyond(step);
  if (rest.length === 0) {
    return beyond;
  }
  return or(beyond, and(stepEqual(step), spellAfter(rest))) as SQL;
}

function castAs(step: KeysetStep): SQL {
  return sql`cast(${param(String(step.value))} as ${sql.raw(step.column.getSQLType())})`;
}

// Keys that all run one way and are never blank compare as a row, which an index reads as one range; otherwise they are spelled out behind a bound on a first key that is never blank, so its index still starts at the cursor.
export function buildCursor(
  def: BaseGridDef,
  columns: GridColumns,
  query: QueryState,
): SQL | undefined {
  if (!query.cursor) {
    return undefined;
  }
  const values = decodeCursor(def, query, query.cursor);
  const steps = listOrderKeys(def, query).map(
    (key, at): KeysetStep => ({
      column: requireColumn(columns, key.field.key),
      field: key.field,
      op: key.direction === "asc" ? "gt" : "lt",
      value: values[at],
    }),
  );
  const [first] = steps;
  const filled = steps.every((step) => !step.field.nullable);
  if (filled && steps.every((step) => step.op === first.op)) {
    const names = sql.join(
      steps.map((step) => step.column),
      sql`, `,
    );
    const places = sql.join(steps.map(castAs), sql`, `);
    return first.op === "gt"
      ? sql`(${names}) > (${places})`
      : sql`(${names}) < (${places})`;
  }
  if (first.value === null || first.field.nullable) {
    return spellAfter(steps);
  }
  const bound = first.op === "gt" ? "gte" : "lte";
  return and(
    compare(first.column, first.field, bound, first.value),
    spellAfter(steps),
  );
}
