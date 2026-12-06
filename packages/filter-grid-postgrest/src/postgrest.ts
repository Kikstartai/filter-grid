import {
  buildKeysetCondition,
  buildQueryCondition,
  expandRow,
  getField,
  GROUP_KEEP_ORDER,
  listOrderKeys,
  validateRead,
  listReadFields,
  resolveKeyField,
  SourceError,
  type BaseFieldDef,
  type BaseGridDef,
  type AndCondition,
  type Condition,
  type NotCondition,
  type OrCondition,
  type QueryState,
  type RowCondition,
  type TextMatch,
} from "@kikstart/filter-grid";

export interface PostgrestOrder {
  column: string;
  ascending: boolean;
}

export interface PostgrestRead {
  relation?: string;
  select: string;
  where: string | null;
  order: PostgrestOrder[];
  limit: number | null;
}

const COLUMN = /^[a-z_][a-z0-9_]*$/;

export function column(name: string): string {
  if (!COLUMN.test(name)) {
    throw new Error(`"${name}" is not a plain column name`);
  }
  return name;
}

// A value is always double-quoted, so a comma, a dot, a colon or a parenthesis in it never ends the term.
export function quote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function list(values: string[]): string {
  return `(${values.map(quote).join(",")})`;
}

function arrayLiteral(values: string[]): string {
  return `{${values.map(quote).join(",")}}`;
}

// The pattern's own wildcards are escaped, so a percent sign or an underscore in what the user typed is plain text.
function likePattern(value: string, before: boolean, after: boolean): string {
  const escaped = value.replace(/[\\%_]/g, (match) => `\\${match}`);
  return quote(`${before ? "*" : ""}${escaped}${after ? "*" : ""}`);
}

function and(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `and(${parts.join(",")})`;
}

function or(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `or(${parts.join(",")})`;
}

function requireField(def: BaseGridDef, key: string): BaseFieldDef {
  const field = getField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  return field;
}

const LIKE_SIDES: Record<TextMatch, [boolean, boolean]> = {
  contains: [true, true],
  starts_with: [false, true],
  ends_with: [true, false],
};

type LeafCondition = Exclude<
  Condition,
  AndCondition | OrCondition | NotCondition | RowCondition
>;

// A leaf is column.operator.operand, and its negation puts not. before the operator.
function printLeaf(condition: LeafCondition, negated: boolean): string {
  const name = column(condition.field);
  const not = negated ? "not." : "";
  switch (condition.type) {
    case "compare":
      return `${name}.${not}${condition.op}.${quote(condition.value)}`;
    case "null":
      return `${name}.${not}is.null`;
    case "empty":
      return `${name}.${not}eq.{}`;
    case "in":
      return `${name}.${not}in.${list(condition.values)}`;
    case "has_any":
      return `${name}.${not}ov.${arrayLiteral(condition.values)}`;
    case "has_all":
      return `${name}.${not}cs.${arrayLiteral(condition.values)}`;
    case "text": {
      const [before, after] = LIKE_SIDES[condition.match];
      return `${name}.${not}ilike.${likePattern(condition.value, before, after)}`;
    }
    default: {
      const unknown: never = condition;
      throw new Error(`unknown condition ${JSON.stringify(unknown)}`);
    }
  }
}

function printNegation(def: BaseGridDef, condition: Condition): string {
  switch (condition.type) {
    case "and":
    case "or": {
      const opposite = condition.type === "and" ? "or" : "and";
      return condition.conditions.length === 0
        ? printTerm(def, { type: opposite, conditions: [] })
        : `not.${printTerm(def, condition)}`;
    }
    case "not":
      return printTerm(def, condition.condition);
    case "row":
      return printNegation(def, expandRow(condition));
    default:
      return printLeaf(condition, true);
  }
}

// PostgREST has no literal true or false, so they are a test of the key, which is never blank.
function printTerm(def: BaseGridDef, condition: Condition): string {
  switch (condition.type) {
    case "and":
      return condition.conditions.length === 0
        ? `${column(resolveKeyField(def))}.not.is.null`
        : and(condition.conditions.map((part) => printTerm(def, part)));
    case "or":
      return condition.conditions.length === 0
        ? `${column(resolveKeyField(def))}.is.null`
        : or(condition.conditions.map((part) => printTerm(def, part)));
    case "not":
      return printNegation(def, condition.condition);
    case "row":
      return printTerm(def, expandRow(condition));
    case "compare":
    case "null":
    case "empty":
    case "in":
    case "has_any":
    case "has_all":
    case "text":
      return printLeaf(condition, false);
    default: {
      const unknown: never = condition;
      throw new Error(`unknown condition ${JSON.stringify(unknown)}`);
    }
  }
}

function printConditions(
  def: BaseGridDef,
  condition: Condition | null,
): string[] {
  if (condition === null) {
    return [];
  }
  const parts = condition.type === "and" ? condition.conditions : [condition];
  return parts.map((part) => printTerm(def, part));
}

export function listConditions(def: BaseGridDef, query: QueryState): string[] {
  const problem = validateRead(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return printConditions(def, buildQueryCondition(def, query));
}

export function toWhere(conditions: string[]): string | null {
  return conditions.length === 0 ? null : and(conditions);
}

export function selectColumns(def: BaseGridDef): string {
  return listReadFields(def)
    .map((field) => column(field.key))
    .join(",");
}

export function buildPageRead(
  def: BaseGridDef,
  query: QueryState,
  limit: number,
): PostgrestRead {
  const conditions = [
    ...listConditions(def, query),
    ...printConditions(def, buildKeysetCondition(def, query)),
  ];
  const keys = listOrderKeys(def, query);
  return {
    select: selectColumns(def),
    where: toWhere(conditions),
    order: keys.map((key) => ({
      column: column(key.field.key),
      ascending: key.direction === "asc",
    })),
    limit: limit + 1,
  };
}

export function sumAlias(field: string): string {
  return `${column(field)}_sum`;
}

function sumList(def: BaseGridDef): string[] {
  return (def.totalFields ?? []).map(
    (key) => `${sumAlias(key)}:${column(key)}.sum()`,
  );
}

export function buildTotalRead(
  def: BaseGridDef,
  query: QueryState,
): PostgrestRead {
  return {
    select: ["count()", ...sumList(def)].join(","),
    where: toWhere(listConditions(def, query)),
    order: [],
    limit: null,
  };
}

// Each field is counted under the other filters and never its own, so a facet shows what picking another of its values would give.
export function buildFacetRead(
  def: BaseGridDef,
  query: QueryState,
  key: string,
): PostgrestRead {
  const others: QueryState = {
    ...query,
    filters: query.filters.filter((item) => item.field !== key),
    group: [],
    cursor: null,
  };
  return {
    select: [`value:${column(key)}`, "count()", ...sumList(def)].join(","),
    where: toWhere(listConditions(def, others)),
    order: [],
    limit: null,
  };
}

function labelColumn(def: BaseGridDef, key: string, alias: string): string[] {
  const field = requireField(def, key);
  return field.lookup
    ? [`${alias}:${column(field.lookup.labelField)}.min()`]
    : [];
}

// PostgREST orders by the count() aggregate and cuts with limit, so the database counts, orders and keeps the largest groups of the query's first group field.
export function buildGroupRead(
  def: BaseGridDef,
  query: QueryState,
  limit: number,
): PostgrestRead {
  const [key] = query.group;
  if (key === undefined) {
    throw new SourceError("invalid_value", { field: "group" });
  }
  const name = column(key);
  return {
    select: [
      `value:${name}`,
      ...labelColumn(def, key, "label"),
      "count()",
      ...sumList(def),
    ].join(","),
    where: toWhere(listConditions(def, { ...query, group: [], cursor: null })),
    order: GROUP_KEEP_ORDER.map((order) => ({
      column: order.by === "count" ? "count" : name,
      ascending: order.direction === "asc",
    })),
    limit,
  };
}

export interface PostgrestLookup {
  relation: string;
  value: string;
  label: string;
  order?: string;
}

export const OPTION_LIMIT = 20;
const OPTION_TEXT_MIN = 2;
const OPTION_TEXT_MAX = 80;

// The filter goes through a logic tree, the one place PostgREST reads a quoted value.
export function buildOptionRead(
  lookup: PostgrestLookup,
  search: { value?: string; query?: string },
): PostgrestRead {
  const value = column(lookup.value);
  const label = column(lookup.label);
  const base = {
    relation: lookup.relation,
    select: `value:${value},label:${label}`,
    order: [{ column: column(lookup.order ?? lookup.label), ascending: true }],
  };
  if (search.value !== undefined) {
    return { ...base, where: `${value}.eq.${quote(search.value)}`, limit: 1 };
  }
  const text = (search.query ?? "").trim().slice(0, OPTION_TEXT_MAX);
  if (text.length < OPTION_TEXT_MIN) {
    return { ...base, where: null, limit: OPTION_LIMIT };
  }
  return {
    ...base,
    where: `${label}.ilike.${likePattern(text, true, true)}`,
    limit: OPTION_LIMIT,
  };
}
