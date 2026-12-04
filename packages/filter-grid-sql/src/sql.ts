import {
  listGridCapabilities,
  validateFilterOps,
  getField,
  getSortField,
  GROUP_LIMIT,
  isCombineOr,
  isPointBounds,
  isNumberType,
  isValidFieldValue,
  readRowKey,
  resolveKeyField,
  listReadFields,
  listSearchFields,
  resolveFilterType,
  toFilterBounds,
  validateQueryValues,
  resolveCellComparison,
  SourceError,
  toEditFailure,
  type CellEdit,
  type EditFailure,
  type GridValue,
  type BaseFieldDef,
  type FieldType,
  type Filter,
  type FilterBounds,
  type FilterOp,
  type GridRow,
  type PageResult,
  type QueryState,
  type SortDirection,
} from "@kikstart/filter-grid";

import {
  PAGE_LIMIT_MAX,
  resolveSqlLimits,
  validateIndexedFields,
  type SqlGridDef,
} from "./sql-def.ts";

export type SqlValue = string | string[] | null;

export interface SqlQuery {
  text: string;
  values: SqlValue[];
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

const IDENTIFIER_MAX_LENGTH = 63;

const HASH_LENGTH = 8;

export const SQL_CASTS: Record<FieldType, string> = {
  id: "uuid",
  text: "text",
  enum: "text",
  integer: "bigint",
  decimal: "numeric",
  money: "bigint",
  boolean: "boolean",
  date: "date",
  datetime: "timestamptz",
  array: "text",
};

const TABLE_ALIAS = "t";

export function isIdentifier(name: string): boolean {
  return IDENTIFIER.test(name);
}

export function identifier(name: string): string {
  if (!isIdentifier(name)) {
    throw new Error(`"${name}" is not a plain SQL identifier`);
  }
  return name;
}

function hashName(name: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < name.length; index++) {
    hash ^= name.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(HASH_LENGTH, "0");
}

function shortenIdentifier(name: string): string {
  if (name.length <= IDENTIFIER_MAX_LENGTH) {
    return name;
  }
  const kept = IDENTIFIER_MAX_LENGTH - HASH_LENGTH - 1;
  return `${name.slice(0, kept)}_${hashName(name)}`;
}

export function sumColumn(field: string): string {
  return shortenIdentifier(`${identifier(field)}_sum`);
}

function column(name: string): string {
  return `${TABLE_ALIAS}.${identifier(name)}`;
}

function from(def: SqlGridDef): string {
  return `${identifier(def.relation)} ${TABLE_ALIAS}`;
}

export function readExpression(field: BaseFieldDef, name: string): string {
  if (field.type === "datetime") {
    return `to_char(${name} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  }
  if (field.type === "date") {
    return `to_char(${name}, 'YYYY-MM-DD')`;
  }
  return isNumberType(field.type) ? `${name}::float8` : name;
}

function selectExpression(field: BaseFieldDef): string {
  const name = column(field.key);
  const read = readExpression(field, name);
  return read === name ? name : `${read} AS ${identifier(field.key)}`;
}

function requireField(def: SqlGridDef, key: string): BaseFieldDef {
  const field = getField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", {
      field: key,
    });
  }
  return field;
}

function requireSortField(def: SqlGridDef, key: string): BaseFieldDef {
  return getSortField(def, key) ?? requireField(def, key);
}

function searchPart(field: BaseFieldDef, prefix: string): string {
  const name = `${prefix}${identifier(field.key)}`;
  const text =
    field.type === "text" || field.type === "enum" ? name : `${name}::text`;
  return field.nullable ? `coalesce(${text}, '')` : text;
}

export function searchExpression(def: SqlGridDef, prefix = ""): string {
  return listSearchFields(def)
    .map((key) => searchPart(requireField(def, key), prefix))
    .join(" || ' ' || ");
}

export function assertDeclared(def: SqlGridDef, query: QueryState): void {
  const refused = validateFilterOps(def, query);
  if (refused) {
    throw new SourceError(refused.code, refused.params);
  }
  const problem = validateQueryValues(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  const unindexed = validateIndexedFields(def, query);
  if (unindexed) {
    throw new SourceError(unindexed.code, unindexed.params);
  }
  // The keyset compares the last row's sort values, so a column that may hold no value cannot page.
  const blank = query.sort.find((sort) => getField(def, sort.field)?.nullable);
  if (blank) {
    throw new SourceError("sort_nullable", {
      field: blank.field,
    });
  }
  if (!listGridCapabilities(def).allows(query)) {
    throw new SourceError("invalid_query");
  }
}

export class Params {
  readonly values: SqlValue[] = [];

  addList(values: string[], field: BaseFieldDef): string {
    this.values.push(values);
    return `$${this.values.length}::${SQL_CASTS[field.type]}[]`;
  }

  add(value: SqlValue, field: BaseFieldDef): string {
    this.values.push(value);
    const cast = SQL_CASTS[field.type];
    const type = field.type === "array" ? `${cast}[]` : cast;
    return `$${this.values.length}::${type}`;
  }

  addTextList(values: string[]): string {
    this.values.push(values);
    return `$${this.values.length}::text[]`;
  }

  addText(value: string): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export function selectList(def: SqlGridDef): string {
  return listReadFields(def).map(selectExpression).join(", ");
}

interface Filtered {
  params: Params;
  clauses: string[];
}

function either(parts: string[]): string {
  return parts.length > 1 ? `(${parts.join(" OR ")})` : parts[0];
}

// An excluded range is written as the two sides outside it, never as NOT (…): each side stays a plain comparison, and an empty cell is outside every range.
function boundsClauses(
  field: BaseFieldDef,
  bounds: FilterBounds,
  params: Params,
): string[] {
  const name = column(field.key);
  if (isPointBounds(bounds) && bounds.min !== null) {
    const place = params.add(bounds.min, field);
    if (!bounds.outside) {
      return [`${name} = ${place}`];
    }
    const sides = [`${name} <> ${place}`];
    return [either(field.nullable ? [...sides, `${name} IS NULL`] : sides)];
  }
  const { outside } = bounds;
  const parts: string[] = [];
  if (bounds.min !== null) {
    const inside = bounds.minOpen ? ">" : ">=";
    const operator = outside ? (bounds.minOpen ? "<=" : "<") : inside;
    parts.push(`${name} ${operator} ${params.add(bounds.min, field)}`);
  }
  if (bounds.max !== null) {
    const inside = bounds.maxOpen ? "<" : "<=";
    const operator = outside ? (bounds.maxOpen ? ">=" : ">") : inside;
    parts.push(`${name} ${operator} ${params.add(bounds.max, field)}`);
  }
  if (!outside) {
    return parts;
  }
  return [either(field.nullable ? [...parts, `${name} IS NULL`] : parts)];
}

const LIKE_PATTERNS: Partial<Record<FilterOp, (value: string) => string>> = {
  contains: (value) => `%${value}%`,
  not_contains: (value) => `%${value}%`,
  starts_with: (value) => `${value}%`,
  ends_with: (value) => `%${value}`,
};

function textClause(
  field: BaseFieldDef,
  filter: Filter,
  params: Params,
): string {
  const name = column(field.key);
  const value = "value" in filter ? filter.value.trim() : "";
  if (filter.op === "eq") {
    return `${name} = ${params.addText(value)}`;
  }
  if (filter.op === "neq") {
    return `${name} IS DISTINCT FROM ${params.addText(value)}`;
  }
  const like = LIKE_PATTERNS[filter.op];
  if (!like) {
    throw new SourceError("invalid_op", {
      field: filter.field,
      op: filter.op,
    });
  }
  const pattern = params.addText(like(escapeLike(value)));
  if (filter.op !== "not_contains") {
    return `${name} ILIKE ${pattern}`;
  }
  return field.nullable
    ? `(${name} NOT ILIKE ${pattern} OR ${name} IS NULL)`
    : `${name} NOT ILIKE ${pattern}`;
}

function blankClause(field: BaseFieldDef): string {
  const name = column(field.key);
  return field.type === "array"
    ? `(${name} IS NULL OR cardinality(${name}) = 0)`
    : `${name} IS NULL`;
}

function listReal(values: (string | null)[]): string[] {
  return values.flatMap((value) => (value === null ? [] : [value]));
}

function anyOfClause(
  field: BaseFieldDef,
  values: (string | null)[],
  params: Params,
): string {
  const name = column(field.key);
  const real = listReal(values);
  if (real.length === 0) {
    return blankClause(field);
  }
  const blank = real.length < values.length ? [blankClause(field)] : [];
  if (field.type === "array") {
    return either([`${name} && ${params.addList(real, field)}`, ...blank]);
  }
  const matches =
    real.length === 1
      ? `${name} = ${params.add(real[0], field)}`
      : `${name} = ANY(${params.addList(real, field)})`;
  return either([matches, ...blank]);
}

function noneOfClause(
  field: BaseFieldDef,
  values: (string | null)[],
  params: Params,
): string {
  const name = column(field.key);
  const real = listReal(values);
  const keepsBlank = real.length === values.length;
  if (real.length === 0) {
    return field.type === "array"
      ? `(${name} IS NOT NULL AND cardinality(${name}) > 0)`
      : `${name} IS NOT NULL`;
  }
  const list = params.addList(real, field);
  if (field.type === "array") {
    const outside = `NOT (${name} && ${list})`;
    if (!keepsBlank) {
      return `(${outside} AND cardinality(${name}) > 0)`;
    }
    return field.nullable ? `(${outside} OR ${name} IS NULL)` : outside;
  }
  const outside = `${name} <> ALL(${list})`;
  return keepsBlank && field.nullable
    ? `(${outside} OR ${name} IS NULL)`
    : outside;
}

function filterClauses(
  field: BaseFieldDef,
  item: Filter,
  params: Params,
): string[] {
  const name = column(field.key);
  switch (item.op) {
    case "blank":
      return [blankClause(field)];
    case "not_blank":
      return [`${name} IS NOT NULL`];
    case "in":
      return [anyOfClause(field, item.values, params)];
    case "none_of":
      return [noneOfClause(field, item.values, params)];
    case "all_of":
      return [`${name} @> ${params.addList(listReal(item.values), field)}`];
    default: {
      const bounds =
        resolveFilterType(field) === "text" ? null : toFilterBounds(item);
      return bounds
        ? boundsClauses(field, bounds, params)
        : [textClause(field, item, params)];
    }
  }
}

function anyOf(terms: string[][]): string[] {
  const alternatives = terms
    .filter((parts) => parts.length > 0)
    .map((parts) => (parts.length > 1 ? `(${parts.join(" AND ")})` : parts[0]));
  return alternatives.length > 0 ? [`(${alternatives.join(" OR ")})`] : [];
}

function filter(def: SqlGridDef, query: QueryState): Filtered {
  assertDeclared(def, query);
  const params = new Params();
  const terms = query.filters.map((item) =>
    filterClauses(requireField(def, item.field), item, params),
  );
  const clauses = isCombineOr(query) ? anyOf(terms) : terms.flat();
  if (query.search !== null) {
    const pattern = `%${escapeLike(query.search.trim())}%`;
    clauses.push(
      `(${searchExpression(def, `${TABLE_ALIAS}.`)}) ILIKE ${params.addText(pattern)}`,
    );
  }
  return { params, clauses };
}

function whereClause(clauses: string[]): string {
  return clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
}

function clampLimit(def: SqlGridDef, requested: number): number {
  if (!Number.isFinite(requested) || requested < 1) {
    return resolveSqlLimits(def).pageLimit;
  }
  return Math.min(Math.floor(requested), PAGE_LIMIT_MAX);
}

interface OrderKey {
  field: BaseFieldDef;
  direction: SortDirection;
}

const CURSOR_TEXT_MAX = 2000;
const CURSOR_NUMBER = /^-?\d{1,40}(\.\d{1,40})?(e[+-]?\d{1,3})?$/i;

// The key follows the first sort column, so one index read forward or backward gives the whole order.
function listOrderKeys(def: SqlGridDef, query: QueryState): OrderKey[] {
  return [
    ...query.sort.map((sort) => ({
      field: requireSortField(def, sort.field),
      direction: sort.direction,
    })),
    {
      field: requireField(def, resolveKeyField(def)),
      direction: query.sort[0].direction,
    },
  ];
}

function orderBy(keys: OrderKey[]): string {
  return keys
    .map(
      (key) =>
        `${column(key.field.key)} ${key.direction === "asc" ? "ASC" : "DESC"}`,
    )
    .join(", ");
}

// A cursor holds what the server read from a row, which is wider than what a filter may be given: a float8 prints small and large numbers with an exponent, and a text value may be empty.
function isCursorValue(
  def: SqlGridDef,
  field: BaseFieldDef,
  value: string,
): boolean {
  if (field.type === "text") {
    return value.length <= CURSOR_TEXT_MAX && !value.includes("\u0000");
  }
  if (field.type === "decimal") {
    return CURSOR_NUMBER.test(value);
  }
  return isValidFieldValue(def, field.key, value);
}

function after(key: OrderKey): string {
  return key.direction === "asc" ? ">" : "<";
}

// Columns that all run one way compare as a row, which an index reads as one range; mixed directions have no row form, so they are spelled out behind a bound on the first column, which lets its index still start at the cursor.
function keysetClause(keys: OrderKey[], places: string[]): string {
  const [first] = keys;
  if (keys.every((key) => key.direction === first.direction)) {
    const names = keys.map((key) => column(key.field.key));
    return `(${names.join(", ")}) ${after(first)} (${places.join(", ")})`;
  }
  const spelled = keys.reduceRight((rest, key, at) => {
    const name = column(key.field.key);
    const beyond = `${name} ${after(key)} ${places[at]}`;
    return rest === ""
      ? beyond
      : `(${beyond} OR (${name} = ${places[at]} AND ${rest}))`;
  }, "");
  return `${column(first.field.key)} ${after(first)}= ${places[0]} AND ${spelled}`;
}

export function buildPageSql(
  def: SqlGridDef,
  query: QueryState,
  limit: number,
): SqlQuery {
  const filtered = filter(def, query);
  const { params } = filtered;
  const or = isCombineOr(query);
  const select = selectList(def);
  // An OR across fields has no index that also gives the order, so its rows are read first, behind OFFSET 0, and sorted after: an ordered walk of the sort index would not stop when few rows match.
  const table = or
    ? `(SELECT ${listReadFields(def)
        .map((field) => column(field.key))
        .join(
          ", ",
        )} FROM ${from(def)}${whereClause(filtered.clauses)} OFFSET 0) ${TABLE_ALIAS}`
    : from(def);
  const clauses = or ? [] : filtered.clauses;
  const keys = listOrderKeys(def, query);
  if (query.cursor) {
    const cursor = decodeCursor(query.cursor);
    const values = cursor ? [...cursor.sortValues, cursor.id] : [];
    const usable =
      values.length === keys.length &&
      keys.every((key, at) => isCursorValue(def, key.field, values[at]));
    if (!usable) {
      throw new SourceError("invalid_cursor");
    }
    clauses.push(
      keysetClause(
        keys,
        keys.map((key, at) => params.add(values[at], key.field)),
      ),
    );
  }
  return {
    text: `SELECT ${select} FROM ${table}${whereClause(clauses)} ORDER BY ${orderBy(keys)} LIMIT ${clampLimit(def, limit) + 1}`,
    values: params.values,
  };
}

export function buildRowSql(def: SqlGridDef, id: string): SqlQuery {
  const keyField = requireField(def, resolveKeyField(def));
  const params = new Params();
  return {
    text: `SELECT ${selectList(def)} FROM ${from(def)} WHERE ${column(keyField.key)} = ${params.add(id, keyField)}`,
    values: params.values,
  };
}

export function buildRowsSql(def: SqlGridDef, ids: string[]): SqlQuery {
  const keyField = requireField(def, resolveKeyField(def));
  const params = new Params();
  return {
    text: `SELECT ${selectList(def)} FROM ${from(def)} WHERE ${column(keyField.key)} = ANY(${params.addList(ids, keyField)})`,
    values: params.values,
  };
}

export function buildCappedCountSql(
  def: SqlGridDef,
  query: QueryState,
  cap: number = resolveSqlLimits(def).countCap,
): SqlQuery {
  const { params, clauses } = filter(def, query);
  return {
    text: `SELECT count(*)::int AS count FROM (SELECT 1 FROM ${from(def)}${whereClause(clauses)} LIMIT ${cap + 1}) capped`,
    values: params.values,
  };
}

export function buildExactCountSql(
  def: SqlGridDef,
  query: QueryState,
): SqlQuery {
  const { params, clauses } = filter(def, query);
  return {
    text: `SELECT count(*)::float8 AS count FROM ${from(def)}${whereClause(clauses)}`,
    values: params.values,
  };
}

function sumList(def: SqlGridDef): string {
  return (def.totalFields ?? [])
    .map(
      (key) =>
        `, coalesce(sum(${column(requireField(def, key).key)}), 0)::float8 AS ${sumColumn(key)}`,
    )
    .join("");
}

export function buildTotalSql(def: SqlGridDef, query: QueryState): SqlQuery {
  if ((def.totalFields ?? []).length === 0) {
    throw new Error("the grid declares no totals");
  }
  const { params, clauses } = filter(def, query);
  return {
    text: `SELECT count(*)::float8 AS count${sumList(def)} FROM ${from(def)}${whereClause(clauses)}`,
    values: params.values,
  };
}

// Each field is counted under the other filters and never its own, so a facet shows what picking another of its values would give.
export function buildFacetSql(
  def: SqlGridDef,
  query: QueryState,
  key: string,
): SqlQuery {
  const field = requireField(def, key);
  const { params, clauses } = filter(def, {
    ...query,
    filters: query.filters.filter((item) => item.field !== key),
    group: [],
    cursor: null,
  });
  const name = column(field.key);
  return {
    text: `SELECT ${name}::text AS value, count(*)::float8 AS count${sumList(def)} FROM ${from(def)}${whereClause(clauses)} GROUP BY ${name}`,
    values: params.values,
  };
}

function labelOf(def: SqlGridDef, field: BaseFieldDef): string | null {
  return field.lookup
    ? `min(${column(requireField(def, field.lookup.labelField).key)})::text`
    : null;
}

// Two levels are one statement: every pair is counted, each parent's count and sums are summed over all its pairs, and only the largest parents and, under each, the largest children are kept.
export function buildGroupSql(
  def: SqlGridDef,
  query: QueryState,
  limit: number = GROUP_LIMIT,
): SqlQuery {
  assertDeclared(def, query);
  const [key, subkey] = query.group;
  if (key === undefined) {
    throw new SourceError("invalid_value", {
      field: "group",
    });
  }
  const field = requireField(def, key);
  const { params, clauses } = filter(def, {
    ...query,
    group: [],
    cursor: null,
  });
  const name = column(field.key);
  const label = labelOf(def, field);
  const sums = sumList(def);
  const labelColumn = label ? `, ${label} AS label` : "";
  if (subkey === undefined) {
    return {
      text: `SELECT ${name}::text AS value${labelColumn}, count(*)::float8 AS count${sums} FROM ${from(def)}${whereClause(clauses)} GROUP BY ${name} ORDER BY count(*) DESC, ${name} LIMIT ${limit + 1}`,
      values: params.values,
    };
  }
  const subfield = requireField(def, subkey);
  const subname = column(subfield.key);
  const sublabel = labelOf(def, subfield);
  const totals = (def.totalFields ?? []).map(sumColumn);
  const parentSums = totals
    .map(
      (total) =>
        `, sum(pairs.${total}) OVER (PARTITION BY pairs.value) AS parent_${total}`,
    )
    .join("");
  const pairs = `SELECT ${name}::text AS value${labelColumn}, ${subname}::text AS subvalue${sublabel ? `, ${sublabel} AS sublabel` : ""}, count(*)::float8 AS count${sums} FROM ${from(def)}${whereClause(clauses)} GROUP BY ${name}, ${subname}`;
  const ranked = `SELECT pairs.*, sum(pairs.count) OVER (PARTITION BY pairs.value) AS parent_count${parentSums}, row_number() OVER (PARTITION BY pairs.value ORDER BY pairs.count DESC, pairs.subvalue) AS child_rank FROM (${pairs}) pairs`;
  const ordered = `SELECT ranked.*, dense_rank() OVER (ORDER BY ranked.parent_count DESC, ranked.value) AS parent_rank FROM (${ranked}) ranked`;
  return {
    text: `SELECT * FROM (${ordered}) grouped WHERE parent_rank <= ${limit + 1} AND child_rank <= ${limit} ORDER BY parent_rank, child_rank`,
    values: params.values,
  };
}

export function toPageResult(
  def: SqlGridDef,
  query: QueryState,
  rows: GridRow[],
  limit: number,
): PageResult {
  const size = clampLimit(def, limit);
  const hasNext = rows.length > size;
  const page = hasNext ? rows.slice(0, size) : rows;
  const last = page[page.length - 1];
  if (!hasNext || !last) {
    return { rows: page, nextCursor: null };
  }
  const sortValues = query.sort.map((sort) => {
    const value = last[sort.field];
    if (value === null || value === undefined) {
      throw new Error(`sort column ${sort.field} is missing from the row`);
    }
    return String(value);
  });
  return {
    rows: page,
    nextCursor: encodeCursor({ sortValues, id: readRowKey(def, last) }),
  };
}

export interface Cursor {
  sortValues: string[];
  id: string;
}

const CURSOR_PARTS_MAX = 8;

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(
    JSON.stringify([...cursor.sortValues, cursor.id]),
  ).toString("base64url");
}

export function decodeCursor(raw: string): Cursor | null {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8"),
    );
    if (
      !Array.isArray(parsed) ||
      parsed.length < 2 ||
      parsed.length > CURSOR_PARTS_MAX ||
      !parsed.every((part) => typeof part === "string")
    ) {
      return null;
    }
    const parts = parsed as string[];
    return { sortValues: parts.slice(0, -1), id: parts[parts.length - 1] };
  } catch {
    return null;
  }
}

// Postgres takes at most 65,535 bound values in one statement.
const BIND_MAX = 65_535;

export interface EditCheckRow {
  k: string;
  missing: boolean;
  [column: string]: unknown;
}

export interface EditResultRow {
  failures: EditCheckRow[] | null;
  rows: GridRow[] | null;
}

export interface EditSql extends SqlQuery {
  fields: BaseFieldDef[];
}

function toSqlValue(value: GridValue): SqlValue {
  if (value === null || Array.isArray(value)) {
    return value;
  }
  return String(value);
}

function differs(field: BaseFieldDef, held: string, expected: string): string {
  switch (resolveCellComparison(field)) {
    case "minute":
      return `date_trunc('minute', ${held}) IS DISTINCT FROM date_trunc('minute', ${expected})`;
    case "float":
      return `${held}::float8 IS DISTINCT FROM ${expected}::float8`;
    case "blank_text":
      return `coalesce(${held}, '') IS DISTINCT FROM coalesce(${expected}, '')`;
    case "exact":
      return `${held} IS DISTINCT FROM ${expected}`;
  }
}

function listEditedFields(def: SqlGridDef, edits: CellEdit[]): BaseFieldDef[] {
  const keys = new Set(edits.map((edit) => edit.field));
  return def.fields.filter((field) => keys.has(field.key));
}

// One statement is one transaction: it locks the edited rows in key order, compares every expected value with the value the row now holds, writes all the cells only when every one still matches, and reads the written rows back as the page reads them.
export function buildEditSql(def: SqlGridDef, edits: CellEdit[]): EditSql {
  const keyField = getField(def, resolveKeyField(def));
  const fields = listEditedFields(def, edits);
  if (!keyField || fields.length === 0) {
    throw new SourceError("not_found");
  }
  const perRow = fields.length * 3 + 1;
  const rowCount = new Set(edits.map((edit) => edit.id)).size;
  if (rowCount * perRow > BIND_MAX) {
    throw new SourceError("too_many_edits", {
      max: Math.floor(BIND_MAX / perRow),
    });
  }
  const table = identifier(def.relation);
  const key = identifier(keyField.key);
  const params = new Params();
  const byRow = new Map<string, Map<string, CellEdit>>();
  for (const edit of edits) {
    const cells = byRow.get(edit.id) ?? new Map<string, CellEdit>();
    cells.set(edit.field, edit);
    byRow.set(edit.id, cells);
  }
  const tuples = [...byRow].map(([id, cells]) => {
    const parts = fields.flatMap((field) => {
      const edit = cells.get(field.key);
      return [
        `${params.addText(edit ? "true" : "false")}::boolean`,
        params.add(edit ? toSqlValue(edit.value) : null, field),
        params.add(edit ? toSqlValue(edit.expected) : null, field),
      ];
    });
    return `(${[params.add(id, keyField), ...parts].join(", ")})`;
  });
  const names = fields.flatMap((_, at) => [`s${at}`, `n${at}`, `o${at}`]);
  const checks = fields.flatMap((field, at) => {
    const held = `l.${identifier(field.key)}`;
    return [
      `coalesce(i.s${at} AND ${differs(field, held, `i.o${at}`)}, false) AS c${at}`,
      `${readExpression(field, held)} AS v${at}`,
    ];
  });
  const failed = ["missing", ...fields.map((_, at) => `c${at}`)].join(" OR ");
  const sets = fields.map((field, at) => {
    const column = identifier(field.key);
    return `${column} = CASE WHEN i.s${at} THEN i.n${at} ELSE t.${column} END`;
  });
  const text = `WITH input (k, ${names.join(", ")}) AS (
  VALUES ${tuples.join(",\n    ")}
), locked AS (
  SELECT t.* FROM ${table} t
  WHERE t.${key} IN (SELECT k FROM input)
  ORDER BY t.${key}
  FOR UPDATE
), checked AS (
  SELECT i.k::text AS k, l.${key} IS NULL AS missing,
    ${checks.join(",\n    ")}
  FROM input i LEFT JOIN locked l ON l.${key} = i.k
), written AS (
  UPDATE ${table} AS t SET ${sets.join(", ")}
  FROM input i
  WHERE t.${key} = i.k AND NOT EXISTS (SELECT 1 FROM checked WHERE ${failed})
  RETURNING t.*
)
SELECT
  (SELECT json_agg(checked) FROM checked WHERE ${failed}) AS failures,
  (SELECT json_agg(saved) FROM (SELECT ${selectList(def)} FROM written t) saved) AS rows`;
  return { text, values: params.values, fields };
}

export function listEditFailures(
  sql: EditSql,
  edits: CellEdit[],
  failed: EditCheckRow[],
): EditFailure[] {
  const byId = new Map(failed.map((row) => [row.k, row]));
  return edits.flatMap((edit): EditFailure[] => {
    const row = byId.get(edit.id);
    if (!row) {
      return [];
    }
    if (row.missing) {
      return [toEditFailure(edit, "unknown_row")];
    }
    const at = sql.fields.findIndex((field) => field.key === edit.field);
    if (row[`c${at}`] !== true) {
      return [];
    }
    return [
      {
        ...toEditFailure(edit, "conflict"),
        current: row[`v${at}`] as GridValue,
      },
    ];
  });
}
