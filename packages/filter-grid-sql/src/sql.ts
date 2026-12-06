import {
  buildKeysetCondition,
  buildQueryCondition,
  getField,
  getSortField,
  toNextCursor,
  validateRead,
  type CompareOp,
  type Condition,
  GROUP_KEEP_ORDER,
  GROUP_LIMIT,
  isCombineOr,
  isNumberType,
  isValidFieldValue,
  listOrderKeys,
  resolveKeyField,
  listReadFields,
  resolveCellComparison,
  SourceError,
  toEditFailure,
  type CellEdit,
  type EditFailure,
  type GridValue,
  type BaseFieldDef,
  type FieldType,
  type GridRow,
  type OrderKey,
  type PageResult,
  type QueryState,
  type TextMatch,
} from "@kikstart/filter-grid";

import {
  PAGE_LIMIT_MAX,
  resolveSqlLimits,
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

export function assertValidRead(def: SqlGridDef, query: QueryState): void {
  const problem = validateRead(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
}

export class Params {
  readonly values: SqlValue[] = [];

  private readonly shared = new Map<string, string>();

  private reuse(key: string, place: () => string): string {
    const known = this.shared.get(key);
    if (known !== undefined) {
      return known;
    }
    const added = place();
    this.shared.set(key, added);
    return added;
  }

  share(value: string, field: BaseFieldDef): string {
    return this.reuse(`${field.type}:${value}`, () => this.add(value, field));
  }

  sharePattern(pattern: string): string {
    return this.reuse(`like:${pattern}`, () => this.addText(pattern));
  }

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

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export function selectList(def: SqlGridDef): string {
  return listReadFields(def).map(selectExpression).join(", ");
}

interface Filtered {
  params: Params;
  clauses: string[];
}

const SQL_COMPARE: Record<CompareOp, string> = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
};

const LIKE_PATTERNS: Record<TextMatch, (value: string) => string> = {
  contains: (value) => `%${value}%`,
  starts_with: (value) => `${value}%`,
  ends_with: (value) => `%${value}`,
};

function likePlace(params: Params, match: TextMatch, value: string): string {
  return params.sharePattern(LIKE_PATTERNS[match](escapeLike(value)));
}

function joined(parts: string[], separator: string, empty: string): string {
  return parts.length === 0 ? empty : `(${parts.join(separator)})`;
}

// A keyset may compare the reorder field, which is read but is no field of the def.
function conditionField(def: SqlGridDef, key: string): BaseFieldDef {
  const field = getSortField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  return field;
}

function printNegation(
  def: SqlGridDef,
  condition: Condition,
  params: Params,
): string {
  switch (condition.type) {
    case "null":
      return `${column(condition.field)} IS NOT NULL`;
    case "empty":
      return `cardinality(${column(condition.field)}) > 0`;
    case "in":
      return `${column(condition.field)} <> ALL(${params.addList(condition.values, conditionField(def, condition.field))})`;
    case "text":
      return `${column(condition.field)} NOT ILIKE ${likePlace(params, condition.match, condition.value)}`;
    case "and":
    case "or":
      return `NOT ${printCondition(def, condition, params)}`;
    default:
      return `NOT (${printCondition(def, condition, params)})`;
  }
}

function printCondition(
  def: SqlGridDef,
  condition: Condition,
  params: Params,
): string {
  switch (condition.type) {
    case "and":
      return joined(
        condition.conditions.map((part) => printCondition(def, part, params)),
        " AND ",
        "TRUE",
      );
    case "or":
      return joined(
        condition.conditions.map((part) => printCondition(def, part, params)),
        " OR ",
        "FALSE",
      );
    case "not":
      return printNegation(def, condition.condition, params);
    case "compare": {
      const field = conditionField(def, condition.field);
      const place =
        condition.value === "" ? "''" : params.share(condition.value, field);
      return `${column(field.key)} ${SQL_COMPARE[condition.op]} ${place}`;
    }
    case "row": {
      const names = condition.fields.map(column);
      const places = condition.fields.map((key, at) =>
        params.share(condition.values[at], conditionField(def, key)),
      );
      return `(${names.join(", ")}) ${condition.op === "gt" ? ">" : "<"} (${places.join(", ")})`;
    }
    case "null":
      return `${column(condition.field)} IS NULL`;
    case "empty":
      return `cardinality(${column(condition.field)}) = 0`;
    case "in": {
      const field = conditionField(def, condition.field);
      const name = column(field.key);
      return condition.values.length === 1
        ? `${name} = ${params.share(condition.values[0], field)}`
        : `${name} = ANY(${params.addList(condition.values, field)})`;
    }
    case "has_any":
      return `${column(condition.field)} && ${params.addList(condition.values, conditionField(def, condition.field))}`;
    case "has_all":
      return `${column(condition.field)} @> ${params.addList(condition.values, conditionField(def, condition.field))}`;
    case "text":
      return `${column(condition.field)} ILIKE ${likePlace(params, condition.match, condition.value)}`;
    default: {
      const unknown: never = condition;
      throw new Error(`unknown condition ${JSON.stringify(unknown)}`);
    }
  }
}

function printClauses(
  def: SqlGridDef,
  condition: Condition | null,
  params: Params,
): string[] {
  if (condition === null) {
    return [];
  }
  const parts = condition.type === "and" ? condition.conditions : [condition];
  return parts.map((part) => printCondition(def, part, params));
}

function filter(def: SqlGridDef, query: QueryState): Filtered {
  assertValidRead(def, query);
  const params = new Params();
  return {
    params,
    clauses: printClauses(def, buildQueryCondition(def, query), params),
  };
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

const CURSOR_TEXT_MAX = 2000;
const CURSOR_NUMBER = /^-?\d{1,40}(\.\d{1,40})?(e[+-]?\d{1,3})?$/i;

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
  const keyset = buildKeysetCondition(def, query, (field, value) =>
    isCursorValue(def, field, value),
  );
  clauses.push(...printClauses(def, keyset, params));
  const keys = listOrderKeys(def, query);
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

function printKeepOrder(count: string, value: string): string {
  return GROUP_KEEP_ORDER.map(
    (key) =>
      `${key.by === "count" ? count : value} ${key.direction === "asc" ? "ASC" : "DESC"}`,
  ).join(", ");
}

// Two levels are one statement: every pair is counted, each parent's count and sums are summed over all its pairs, and only the largest parents and, under each, the largest children are kept.
export function buildGroupSql(
  def: SqlGridDef,
  query: QueryState,
  limit: number = GROUP_LIMIT,
): SqlQuery {
  assertValidRead(def, query);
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
      text: `SELECT ${name}::text AS value${labelColumn}, count(*)::float8 AS count${sums} FROM ${from(def)}${whereClause(clauses)} GROUP BY ${name} ORDER BY ${printKeepOrder("count(*)", name)} LIMIT ${limit + 1}`,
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
        `, sum(pairs.${total}) OVER (PARTITION BY pairs.value_key) AS parent_${total}`,
    )
    .join("");
  const pairs = `SELECT ${name} AS value_key, ${name}::text AS value${labelColumn}, ${subname} AS subvalue_key, ${subname}::text AS subvalue${sublabel ? `, ${sublabel} AS sublabel` : ""}, count(*)::float8 AS count${sums} FROM ${from(def)}${whereClause(clauses)} GROUP BY ${name}, ${subname}`;
  const ranked = `SELECT pairs.*, sum(pairs.count) OVER (PARTITION BY pairs.value_key) AS parent_count${parentSums}, row_number() OVER (PARTITION BY pairs.value_key ORDER BY ${printKeepOrder("pairs.count", "pairs.subvalue_key")}) AS child_rank FROM (${pairs}) pairs`;
  const ordered = `SELECT ranked.*, dense_rank() OVER (ORDER BY ${printKeepOrder("ranked.parent_count", "ranked.value_key")}) AS parent_rank FROM (${ranked}) ranked`;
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
  return { rows: page, nextCursor: toNextCursor(def, query, last) };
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
