import {
  getField,
  holdsText,
  isCombineOr,
  listOrderKeys,
  listReadFields,
  listSearchMatches,
  resolveFilterType,
  type BaseFieldDef,
  type CursorValue,
  type Filter,
  type QueryState,
  type SearchMatch,
} from "@kikstart/filter-grid";
import { escapeLike } from "@/lib/grid-query";

import { decodeCursor } from "./sql-cursor";
import type { SqlGridDef } from "./sql-def";
import {
  identifier,
  Params,
  quoteName,
  readExpression,
  type SqlQuery,
} from "./sql";

const TABLE_ALIAS = "t";
const TEXT_ORDER = "COLLATE pg_c_utf8";

// The statement being built: each apply* adds its clauses and placeholders, and toSql prints it.
export interface SqlSelect {
  def: SqlGridDef;
  columns: string;
  from: string;
  where: string[];
  orderBy: string[];
  limit: number | null;
  params: Params;
}

export function column(name: string): string {
  return `${TABLE_ALIAS}.${identifier(name)}`;
}

function ordered(field: BaseFieldDef, expression: string): string {
  return holdsText(field) ? `${expression} ${TEXT_ORDER}` : expression;
}

function and(parts: string[]): string {
  if (parts.length === 0) {
    return "TRUE";
  }
  return parts.length === 1 ? parts[0] : `(${parts.join(" AND ")})`;
}

function or(parts: string[]): string {
  if (parts.length === 0) {
    return "FALSE";
  }
  return parts.length === 1 ? parts[0] : `(${parts.join(" OR ")})`;
}

function selectExpression(field: BaseFieldDef): string {
  const name = column(field.key);
  const read = readExpression(field, name);
  return read === name ? name : `${read} AS ${identifier(field.key)}`;
}

export function startSelect(def: SqlGridDef, columns?: string): SqlSelect {
  return {
    def,
    columns: columns ?? listReadFields(def).map(selectExpression).join(", "),
    from: `${quoteName(def.table)} ${TABLE_ALIAS}`,
    where: [],
    orderBy: [],
    limit: null,
    params: new Params(),
  };
}

export function toSql(select: SqlSelect): SqlQuery {
  const where =
    select.where.length > 0 ? ` WHERE ${select.where.join(" AND ")}` : "";
  const order =
    select.orderBy.length > 0 ? ` ORDER BY ${select.orderBy.join(", ")}` : "";
  const limit = select.limit === null ? "" : ` LIMIT ${select.limit}`;
  return {
    text: `SELECT ${select.columns} FROM ${select.from}${where}${order}${limit}`,
    values: select.params.values,
  };
}

// A UUID has one canonical spelling, lowercase (RFC 9562), so every value of an id field is compared in it.
function bind(params: Params, field: BaseFieldDef, value: string): string {
  return params.share(field.type === "id" ? value.toLowerCase() : value, field);
}

function place(params: Params, field: BaseFieldDef, value: string): string {
  return value === "" ? "''" : bind(params, field, value);
}

function isNull(field: BaseFieldDef): string {
  return `${column(field.key)} IS NULL`;
}

function isEmpty(field: BaseFieldDef): string | null {
  if (field.type === "array") {
    return `cardinality(${column(field.key)}) = 0`;
  }
  return holdsText(field) ? `${column(field.key)} = ''` : null;
}

function isNotEmpty(field: BaseFieldDef): string | null {
  if (field.type === "array") {
    return `cardinality(${column(field.key)}) > 0`;
  }
  return holdsText(field) ? `${column(field.key)} <> ''` : null;
}

function blank(field: BaseFieldDef): string {
  const empty = isEmpty(field);
  return empty ? or([isNull(field), empty]) : isNull(field);
}

function filled(field: BaseFieldDef): string {
  const notEmpty = isNotEmpty(field);
  const notNull = `${column(field.key)} IS NOT NULL`;
  return notEmpty ? and([notNull, notEmpty]) : notNull;
}

// A negation keeps a missing value only on a field that may be blank: there "is not" means anything else, blank included.
function orMissing(field: BaseFieldDef, clause: string): string {
  return field.nullable ? or([clause, isNull(field)]) : clause;
}

type CompareOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte";

const SQL_COMPARE: Record<CompareOp, string> = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
};

function compare(
  params: Params,
  field: BaseFieldDef,
  op: CompareOp,
  value: string,
): string {
  const name = column(field.key);
  const left = op === "eq" || op === "neq" ? name : ordered(field, name);
  return `${left} ${SQL_COMPARE[op]} ${place(params, field, value)}`;
}

function textMatch(
  params: Params,
  field: BaseFieldDef,
  value: string,
  before: boolean,
  after: boolean,
  negated = false,
): string {
  const pattern = `${before ? "%" : ""}${escapeLike(value.trim())}${after ? "%" : ""}`;
  const like = negated ? "NOT ILIKE" : "ILIKE";
  return `${column(field.key)} ${like} ${params.sharePattern(pattern)}`;
}

function listReal(values: (string | null)[]): string[] {
  return values.flatMap((value) => (value === null ? [] : [value]));
}

function inList(params: Params, field: BaseFieldDef, values: string[]): string {
  const name = column(field.key);
  if (field.type === "array") {
    return `${name} && ${params.addList(values, field)}`;
  }
  const asked =
    field.type === "id" ? values.map((v) => v.toLowerCase()) : values;
  return asked.length === 1
    ? `${name} = ${params.share(asked[0], field)}`
    : `${name} = ANY(${params.addList(asked, field)})`;
}

function notInList(
  params: Params,
  field: BaseFieldDef,
  values: string[],
): string {
  const name = column(field.key);
  if (field.type === "array") {
    return `NOT (${name} && ${params.addList(values, field)})`;
  }
  const asked =
    field.type === "id" ? values.map((v) => v.toLowerCase()) : values;
  return `${name} <> ALL(${params.addList(asked, field)})`;
}

function anyOf(
  params: Params,
  field: BaseFieldDef,
  values: (string | null)[],
): string {
  const real = listReal(values);
  if (values.length === 0) {
    return "FALSE";
  }
  if (real.length === 0) {
    return blank(field);
  }
  const matched = inList(params, field, real);
  return real.length < values.length ? or([matched, blank(field)]) : matched;
}

// A NULL already falls out of NOT, so excluding blank adds only the empty text or list.
function noneOf(
  params: Params,
  field: BaseFieldDef,
  values: (string | null)[],
): string {
  const real = listReal(values);
  if (real.length === 0 && values.length > 0) {
    return filled(field);
  }
  const outside = notInList(params, field, real);
  if (real.length === values.length) {
    return orMissing(field, outside);
  }
  const notEmpty = isNotEmpty(field);
  return notEmpty ? and([outside, notEmpty]) : outside;
}

function valueOf(
  params: Params,
  field: BaseFieldDef,
  op: CompareOp,
  given: string,
): string {
  const text = resolveFilterType(field) === "text";
  const value = text ? given.trim() : given;
  if (op === "neq") {
    return orMissing(field, compare(params, field, "neq", value));
  }
  if (text && op !== "eq") {
    return "FALSE";
  }
  return compare(params, field, op, value);
}

// An excluded range is the two sides outside it, never a NOT, so each side stays a plain comparison an index can read.
function betweenOf(
  params: Params,
  field: BaseFieldDef,
  filter: Extract<Filter, { min: string | null }>,
): string {
  if (resolveFilterType(field) === "text") {
    return "FALSE";
  }
  const { min, max } = filter;
  const outside = filter.op === "not_between";
  if (min !== null && min === max) {
    return outside
      ? orMissing(field, compare(params, field, "neq", min))
      : compare(params, field, "eq", min);
  }
  const maxOpen = filter.maxOpen === true;
  const sides: string[] = [];
  if (min !== null) {
    sides.push(compare(params, field, outside ? "lt" : "gte", min));
  }
  if (max !== null) {
    const inside = maxOpen ? "lt" : "lte";
    const beyond = maxOpen ? "gte" : "gt";
    sides.push(compare(params, field, outside ? beyond : inside, max));
  }
  return outside ? orMissing(field, or(sides)) : and(sides);
}

// One filter as SQL, by its operator: a new operator in core is a type error here until it is printed.
function printFilter(
  params: Params,
  field: BaseFieldDef,
  filter: Filter,
): string {
  switch (filter.op) {
    case "blank":
      return blank(field);
    case "not_blank":
      return filled(field);
    case "in":
      return anyOf(params, field, filter.values);
    case "none_of":
      return noneOf(params, field, filter.values);
    case "all_of":
      return `${column(field.key)} @> ${params.addList(listReal(filter.values), field)}`;
    case "in_period":
      return "FALSE";
    case "contains":
      return textMatch(params, field, filter.value, true, true);
    case "starts_with":
      return textMatch(params, field, filter.value, false, true);
    case "ends_with":
      return textMatch(params, field, filter.value, true, false);
    case "not_contains":
      return orMissing(
        field,
        textMatch(params, field, filter.value, true, true, true),
      );
    case "eq":
    case "neq":
    case "gt":
    case "gte":
    case "lt":
    case "lte":
      return valueOf(params, field, filter.op, filter.value);
    case "between":
    case "not_between":
      return betweenOf(params, field, filter);
    default: {
      const unknown: never = filter;
      throw new Error(`unknown filter ${JSON.stringify(unknown)}`);
    }
  }
}

// Under Match any the filters are one OR; otherwise each is its own clause.
export function applyFilters(select: SqlSelect, query: QueryState): SqlSelect {
  const clauses = query.filters.map((filter) => {
    const field = getField(select.def, filter.field);
    return field ? printFilter(select.params, field, filter) : "FALSE";
  });
  if (isCombineOr(query)) {
    select.where.push(or(clauses));
  } else {
    select.where.push(...clauses);
  }
  return select;
}

function printSearchMatch(
  params: Params,
  { field, op, value }: SearchMatch,
): string {
  return op === "eq"
    ? compare(params, field, "eq", value)
    : textMatch(params, field, value, true, true);
}

// Each search word must match at least one search field; a word no field can take matches no row.
export function applySearch(select: SqlSelect, query: QueryState): SqlSelect {
  if (query.search === null) {
    return select;
  }
  for (const matches of listSearchMatches(select.def, query.search)) {
    select.where.push(
      or(matches.map((match) => printSearchMatch(select.params, match))),
    );
  }
  return select;
}

// An OR across fields has no index that also gives the order, so under Match any the rows are read first, behind OFFSET 0, and ordered after: an ordered walk of the sort index would not stop when few rows match.
export function fenceMatchAny(select: SqlSelect, query: QueryState): SqlSelect {
  if (!isCombineOr(query)) {
    return select;
  }
  const names = listReadFields(select.def)
    .map((field) => column(field.key))
    .join(", ");
  const where = select.where.join(" AND ");
  select.from = `(SELECT ${names} FROM ${select.from} WHERE ${where} OFFSET 0) ${TABLE_ALIAS}`;
  select.where = [];
  return select;
}

// Ascending puts blanks last and descending first, the SQL default, so one index serves both ways; the row key follows the first sort column.
export function applySorts(select: SqlSelect, query: QueryState): SqlSelect {
  for (const { field, direction } of listOrderKeys(select.def, query)) {
    const sorted = `${ordered(field, column(field.key))} ${direction === "asc" ? "ASC" : "DESC"}`;
    const nulls = direction === "asc" ? "LAST" : "FIRST";
    select.orderBy.push(field.nullable ? `${sorted} NULLS ${nulls}` : sorted);
  }
  return select;
}

interface KeysetStep {
  field: BaseFieldDef;
  op: "gt" | "lt";
  value: CursorValue;
}

// Past a value ascending lies every blank, and past a blank descending lies every value.
function stepBeyond(params: Params, { field, op, value }: KeysetStep): string {
  if (value === null) {
    return op === "gt" ? "FALSE" : `${column(field.key)} IS NOT NULL`;
  }
  const beyond = compare(params, field, op, value);
  return op === "gt" && field.nullable ? or([beyond, isNull(field)]) : beyond;
}

function stepEqual(params: Params, { field, value }: KeysetStep): string {
  return value === null ? isNull(field) : compare(params, field, "eq", value);
}

// Past the cursor means past it on the first key, or equal there and past it on the rest, nested to the last key.
function spellAfter(params: Params, steps: KeysetStep[]): string {
  const [step, ...rest] = steps;
  const beyond = stepBeyond(params, step);
  if (rest.length === 0) {
    return beyond;
  }
  return or([beyond, and([stepEqual(params, step), spellAfter(params, rest)])]);
}

// Keys that all run one way and are never blank compare as a row, which an index reads as one range; otherwise they are spelled out behind a bound on a first key that is never blank, so its index still starts at the cursor.
export function applyCursor(select: SqlSelect, query: QueryState): SqlSelect {
  if (!query.cursor) {
    return select;
  }
  const values = decodeCursor(select.def, query, query.cursor);
  const steps = listOrderKeys(select.def, query).map(
    (key, at): KeysetStep => ({
      field: key.field,
      op: key.direction === "asc" ? "gt" : "lt",
      value: values[at],
    }),
  );
  const { params } = select;
  const [first] = steps;
  const filled = steps.every((step) => !step.field.nullable);
  if (filled && steps.every((step) => step.op === first.op)) {
    const names = steps.map((step) =>
      ordered(step.field, column(step.field.key)),
    );
    const places = steps.map((step) =>
      bind(params, step.field, String(step.value)),
    );
    select.where.push(
      `(${names.join(", ")}) ${first.op === "gt" ? ">" : "<"} (${places.join(", ")})`,
    );
    return select;
  }
  if (first.value === null || first.field.nullable) {
    select.where.push(spellAfter(params, steps));
    return select;
  }
  select.where.push(
    compare(
      params,
      first.field,
      first.op === "gt" ? "gte" : "lte",
      first.value,
    ),
    spellAfter(params, steps),
  );
  return select;
}

export function applyLimit(select: SqlSelect, limit: number): SqlSelect {
  select.limit = limit;
  return select;
}
