import {
  getField,
  holdsText,
  isCombineOr,
  listSearchMatches,
  resolveFilterType,
  SourceError,
  validateRead,
  type BaseFieldDef,
  type BaseGridDef,
  type Filter,
  type QueryState,
  type SearchMatch,
} from "@kikstart/filter-grid";
import {
  and,
  arrayContains,
  arrayOverlaps,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  not,
  notIlike,
  notInArray,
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

type CompareOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte";

const COMPARE = { eq, neq: ne, gt, gte, lt, lte };

function all(parts: SQL[]): SQL {
  return parts.length === 1 ? parts[0] : (and(...parts) ?? sql`true`);
}

function any(parts: SQL[]): SQL {
  return parts.length === 1 ? parts[0] : (or(...parts) ?? MATCH_NONE);
}

// A UUID has one canonical spelling, lowercase (RFC 9562), so every value of an id field is compared in it.
function operand(field: BaseFieldDef, value: string): string {
  return field.type === "id" ? value.toLowerCase() : value;
}

export function compare(
  column: PgColumn,
  field: BaseFieldDef,
  op: CompareOp,
  value: string,
): SQL {
  return COMPARE[op](column, param(operand(field, value)));
}

function empty(column: PgColumn, field: BaseFieldDef): SQL | null {
  if (field.type === "array") {
    return sql`cardinality(${column}) = 0`;
  }
  return holdsText(field) ? eq(column, "") : null;
}

function notEmpty(column: PgColumn, field: BaseFieldDef): SQL | null {
  if (field.type === "array") {
    return sql`cardinality(${column}) > 0`;
  }
  return holdsText(field) ? ne(column, "") : null;
}

// An empty text or list is as blank as a missing value.
function blank(column: PgColumn, field: BaseFieldDef): SQL {
  const isEmpty = empty(column, field);
  return isEmpty ? any([isNull(column), isEmpty]) : isNull(column);
}

function filled(column: PgColumn, field: BaseFieldDef): SQL {
  const isNotEmpty = notEmpty(column, field);
  return isNotEmpty ? all([isNotNull(column), isNotEmpty]) : isNotNull(column);
}

// A negation keeps a missing value only on a field that may be blank: there "is not" means anything else, blank included.
function orMissing(column: PgColumn, field: BaseFieldDef, kept: SQL): SQL {
  return field.nullable ? any([kept, isNull(column)]) : kept;
}

function listReal(values: (string | null)[]): string[] {
  return values.flatMap((value) => (value === null ? [] : [value]));
}

function inList(column: PgColumn, field: BaseFieldDef, values: string[]): SQL {
  if (field.type === "array") {
    return arrayOverlaps(column, param(values));
  }
  const asked = values.map((value) => operand(field, value));
  return asked.length === 1
    ? eq(column, param(asked[0]))
    : inArray(column, asked.map(param));
}

function notInList(
  column: PgColumn,
  field: BaseFieldDef,
  values: string[],
): SQL {
  if (field.type === "array") {
    return not(arrayOverlaps(column, param(values)));
  }
  return notInArray(
    column,
    values.map((value) => param(operand(field, value))),
  );
}

function anyOf(
  column: PgColumn,
  field: BaseFieldDef,
  values: (string | null)[],
): SQL {
  const real = listReal(values);
  if (values.length === 0) {
    return MATCH_NONE;
  }
  if (real.length === 0) {
    return blank(column, field);
  }
  const matched = inList(column, field, real);
  return real.length < values.length
    ? any([matched, blank(column, field)])
    : matched;
}

// A NULL already falls out of NOT, so excluding blank adds only the empty text or list.
function noneOf(
  column: PgColumn,
  field: BaseFieldDef,
  values: (string | null)[],
): SQL {
  const real = listReal(values);
  if (real.length === 0 && values.length > 0) {
    return filled(column, field);
  }
  const outside = notInList(column, field, real);
  if (real.length === values.length) {
    return orMissing(column, field, outside);
  }
  const isNotEmpty = notEmpty(column, field);
  return isNotEmpty ? all([outside, isNotEmpty]) : outside;
}

// A Postgres LIKE pattern reads a backslash, % and _ as its own syntax, so literal text escapes each with the default escape, a backslash.
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export function likePattern(
  value: string,
  before: boolean,
  after: boolean,
): SQL {
  const text = escapeLike(value.trim());
  return param(`${before ? "%" : ""}${text}${after ? "%" : ""}`);
}

function valueOf(
  column: PgColumn,
  field: BaseFieldDef,
  op: CompareOp,
  given: string,
): SQL {
  const text = resolveFilterType(field) === "text";
  const value = text ? given.trim() : given;
  if (op === "neq") {
    return orMissing(column, field, compare(column, field, "neq", value));
  }
  if (text && op !== "eq") {
    return MATCH_NONE;
  }
  return compare(column, field, op, value);
}

// An excluded range is the two sides outside it, never a NOT, so each side stays a plain comparison an index can read.
function betweenOf(
  column: PgColumn,
  field: BaseFieldDef,
  filter: Extract<Filter, { min: string | null }>,
): SQL {
  if (resolveFilterType(field) === "text") {
    return MATCH_NONE;
  }
  const { min, max } = filter;
  const outside = filter.op === "not_between";
  if (min !== null && min === max) {
    return outside
      ? orMissing(column, field, compare(column, field, "neq", min))
      : compare(column, field, "eq", min);
  }
  const maxOpen = filter.maxOpen === true;
  const sides: SQL[] = [];
  if (min !== null) {
    sides.push(compare(column, field, outside ? "lt" : "gte", min));
  }
  if (max !== null) {
    const inside = maxOpen ? "lt" : "lte";
    const beyond = maxOpen ? "gte" : "gt";
    sides.push(compare(column, field, outside ? beyond : inside, max));
  }
  return outside ? orMissing(column, field, any(sides)) : all(sides);
}

// One filter by its operator: a new operator in core is a type error here until it is built.
export function buildFilter(
  column: PgColumn,
  field: BaseFieldDef,
  filter: Filter,
): SQL {
  switch (filter.op) {
    case "blank":
      return blank(column, field);
    case "not_blank":
      return filled(column, field);
    case "in":
      return anyOf(column, field, filter.values);
    case "none_of":
      return noneOf(column, field, filter.values);
    case "all_of":
      return arrayContains(column, param(listReal(filter.values)));
    case "in_period":
      return MATCH_NONE;
    case "contains":
      return ilike(column, likePattern(filter.value, true, true));
    case "starts_with":
      return ilike(column, likePattern(filter.value, false, true));
    case "ends_with":
      return ilike(column, likePattern(filter.value, true, false));
    case "not_contains":
      return orMissing(
        column,
        field,
        notIlike(column, likePattern(filter.value, true, true)),
      );
    case "eq":
    case "neq":
    case "gt":
    case "gte":
    case "lt":
    case "lte":
      return valueOf(column, field, filter.op, filter.value);
    case "between":
    case "not_between":
      return betweenOf(column, field, filter);
    default: {
      const unknown: never = filter;
      throw new Error(`unknown filter ${JSON.stringify(unknown)}`);
    }
  }
}

// The request is refused here, before any SQL, when the def cannot answer it: an unknown field, an operator its field does not take, a value past a cap, a period not yet literal.
export function buildFilters(
  def: BaseGridDef,
  columns: GridColumns,
  query: QueryState,
): SQL | undefined {
  const problem = validateRead(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  if (query.filters.length === 0) {
    return undefined;
  }
  const conditions = query.filters.map((filter) => {
    const field = getField(def, filter.field);
    return field
      ? buildFilter(requireColumn(columns, field.key), field, filter)
      : MATCH_NONE;
  });
  return isCombineOr(query) ? any(conditions) : all(conditions);
}

function buildSearchMatch(
  columns: GridColumns,
  { field, op, value }: SearchMatch,
): SQL {
  const column = requireColumn(columns, field.key);
  return op === "eq"
    ? compare(column, field, "eq", value)
    : ilike(column, likePattern(value, true, true));
}

// Each search word must match at least one search field; a word no field can take matches no row.
export function buildSearch(
  def: BaseGridDef,
  columns: GridColumns,
  query: QueryState,
): SQL | undefined {
  if (query.search === null) {
    return undefined;
  }
  const words = listSearchMatches(def, query.search).map((matches) =>
    any(matches.map((match) => buildSearchMatch(columns, match))),
  );
  return words.length === 0 ? undefined : all(words);
}
