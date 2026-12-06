import {
  buildCountQuery,
  buildFacetsQuery,
  buildGroupsQuery,
  buildRowsQuery,
  buildTotalsQuery,
  getField,
  getSortField,
  holdsText,
  isCombineOr,
  isNumberType,
  listReadFields,
  normalizeOperand,
  resolveCellComparison,
  resolveKeyField,
  SourceError,
  toEditFailure,
  toPageResult as toPage,
  validateRead,
  type BaseFieldDef,
  type BucketKey,
  type BucketOrder,
  type CellEdit,
  type CompareOp,
  type Condition,
  type CountQuery,
  type EditFailure,
  type ExportQuery,
  type FacetsQuery,
  type FieldType,
  type GridRow,
  type GridValue,
  type GroupsQuery,
  type LaneCountsQuery,
  type LaneRowsQuery,
  type OptionsQuery,
  type OrderTerm,
  type PageResult,
  type QueryState,
  type RowsQuery,
  type TextMatch,
  type TotalsQuery,
} from "@kikstart/filter-grid";

import type { SqlGridDef } from "./sql-def.ts";

export type SqlValue = string | (string | null)[] | null;

export interface SqlQuery {
  text: string;
  values: SqlValue[];
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

const IDENTIFIER_MAX_LENGTH = 63;

const HASH_LENGTH = 8;

// Code point order, the order core gives text in every source.
const TEXT_ORDER = "COLLATE pg_c_utf8";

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

  addCastList(values: (string | null)[], cast: string): string {
    this.values.push(values);
    return `$${this.values.length}::${cast}[]`;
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

function ordered(field: BaseFieldDef, expression: string): string {
  return holdsText(field) ? `${expression} ${TEXT_ORDER}` : expression;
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

function printCompare(
  field: BaseFieldDef,
  op: CompareOp,
  place: string,
): string {
  const name = column(field.key);
  const left = op === "eq" || op === "neq" ? name : ordered(field, name);
  return `${left} ${SQL_COMPARE[op]} ${place}`;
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
      return printCompare(field, condition.op, place);
    }
    case "row": {
      const fields = condition.fields.map((key) => conditionField(def, key));
      const names = fields.map((field) => ordered(field, column(field.key)));
      const places = fields.map((field, at) =>
        params.share(condition.values[at], field),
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

function whereClause(clauses: string[]): string {
  return clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
}

function printWhere(def: SqlGridDef, where: Condition, params: Params): string {
  return whereClause(printClauses(def, where, params));
}

function printDirection(direction: OrderTerm["direction"]): string {
  return direction === "asc" ? "ASC" : "DESC";
}

function orderBy(def: SqlGridDef, order: OrderTerm[]): string {
  return order
    .map((term) => {
      const field = conditionField(def, term.field);
      const sorted = `${ordered(field, column(field.key))} ${printDirection(term.direction)}`;
      if (!field.nullable) {
        return sorted;
      }
      return `${sorted} NULLS ${term.nulls === "last" ? "LAST" : "FIRST"}`;
    })
    .join(", ");
}

// An OR across fields has no index that also gives the order, so under Match any the rows are read first, behind OFFSET 0, and sorted after: an ordered walk of the sort index would not stop when few rows match.
function printOrderedSql(
  def: SqlGridDef,
  rows: RowsQuery,
  matchAny: boolean,
  limit: number,
): SqlQuery {
  const params = new Params();
  const filtered = printClauses(def, rows.where, params);
  const table = matchAny
    ? `(SELECT ${listReadFields(def)
        .map((field) => column(field.key))
        .join(
          ", ",
        )} FROM ${from(def)}${whereClause(filtered)} OFFSET 0) ${TABLE_ALIAS}`
    : from(def);
  const clauses = [
    ...(matchAny ? [] : filtered),
    ...printClauses(def, rows.after, params),
  ];
  return {
    text: `SELECT ${selectList(def)} FROM ${table}${whereClause(clauses)} ORDER BY ${orderBy(def, rows.order)} LIMIT ${limit}`,
    values: params.values,
  };
}

export function printRowsSql(
  def: SqlGridDef,
  rows: RowsQuery,
  matchAny = false,
): SqlQuery {
  return printOrderedSql(def, rows, matchAny, rows.limit + 1);
}

// An export reads every row in one statement, after its count proved them within the ceiling.
export function printExportSql(
  def: SqlGridDef,
  exported: ExportQuery,
  matchAny = false,
): SqlQuery {
  return printOrderedSql(def, exported.rows, matchAny, exported.rows.limit);
}

export function buildPageSql(
  def: SqlGridDef,
  query: QueryState,
  limit: number,
): SqlQuery {
  return printRowsSql(
    def,
    buildRowsQuery(def, query, limit),
    isCombineOr(query),
  );
}

export function buildRowSql(def: SqlGridDef, id: string): SqlQuery {
  const keyField = requireField(def, resolveKeyField(def));
  const params = new Params();
  return {
    text: `SELECT ${selectList(def)} FROM ${from(def)} WHERE ${column(keyField.key)} = ${params.add(id, keyField)}`,
    values: params.values,
  };
}

// A capped count stops reading one row past the cap.
export function printCountSql(def: SqlGridDef, count: CountQuery): SqlQuery {
  const params = new Params();
  const where = printWhere(def, count.where, params);
  return {
    text:
      count.cap === null
        ? `SELECT count(*)::float8 AS count FROM ${from(def)}${where}`
        : `SELECT count(*)::int AS count FROM (SELECT 1 FROM ${from(def)}${where} LIMIT ${count.cap + 1}) capped`,
    values: params.values,
  };
}

interface LaneWhere {
  lanes: string;
  where: string;
}

// One statement answers every lane: each lane's own subquery reads the lane column's index for its lane, over unnest of the lanes asked for.
function printLaneWhere(
  def: SqlGridDef,
  query: LaneCountsQuery | LaneRowsQuery,
  params: Params,
): LaneWhere {
  const lane = requireField(def, query.lane);
  const clauses = printClauses(def, query.where, params);
  return {
    lanes: params.addList(query.lanes, lane),
    where: whereClause([...clauses, `${column(lane.key)} = l.lane`]),
  };
}

const LANE_KEY = "lane#";
const LANE_AT = "at#";

// Each lane reads its own ordered page, one row past the limit, so no lane reads more than that; the row number keeps each lane's order through the join, and a quoted name with # cannot be a field's.
export function printLaneRowsSql(
  def: SqlGridDef,
  laneRows: LaneRowsQuery,
): SqlQuery {
  const params = new Params();
  const { lanes, where } = printLaneWhere(def, laneRows, params);
  const order = orderBy(def, laneRows.order);
  return {
    text: `SELECT l.lane::text AS "${LANE_KEY}", p.* FROM unnest(${lanes}) WITH ORDINALITY AS l(lane, at) CROSS JOIN LATERAL (SELECT ${selectList(def)}, row_number() OVER (ORDER BY ${order}) AS "${LANE_AT}" FROM ${from(def)}${where} ORDER BY ${order} LIMIT ${laneRows.limit + 1}) p ORDER BY l.at, p."${LANE_AT}"`,
    values: params.values,
  };
}

export function groupLaneRows(fetched: GridRow[]): Map<string, GridRow[]> {
  const byLane = new Map<string, GridRow[]>();
  for (const { [LANE_KEY]: lane, [LANE_AT]: _at, ...row } of fetched) {
    const held = byLane.get(String(lane)) ?? [];
    held.push(row);
    byLane.set(String(lane), held);
  }
  return byLane;
}

// Each lane is counted in its own bounded subquery, so one statement never reads past the cap in any lane.
export function printLaneCountsSql(
  def: SqlGridDef,
  counts: LaneCountsQuery,
): SqlQuery {
  const params = new Params();
  const { lanes, where } = printLaneWhere(def, counts, params);
  return {
    text: `SELECT l.lane::text AS lane, (SELECT count(*)::int FROM (SELECT 1 FROM ${from(def)}${where} LIMIT ${counts.cap + 1}) capped) AS count FROM unnest(${lanes}) AS l(lane)`,
    values: params.values,
  };
}

export function buildCappedCountSql(
  def: SqlGridDef,
  query: QueryState,
): SqlQuery {
  return printCountSql(def, buildCountQuery(def, query));
}

export function buildExactCountSql(
  def: SqlGridDef,
  query: QueryState,
): SqlQuery {
  return printCountSql(def, buildCountQuery(def, query, true));
}

function sumList(def: SqlGridDef, sums: string[]): string {
  return sums
    .map(
      (key) =>
        `, coalesce(sum(${column(requireField(def, key).key)}), 0)::float8 AS ${sumColumn(key)}`,
    )
    .join("");
}

export function printTotalsSql(def: SqlGridDef, totals: TotalsQuery): SqlQuery {
  if (totals.sums.length === 0) {
    throw new Error("the grid declares no totals");
  }
  const params = new Params();
  return {
    text: `SELECT count(*)::float8 AS count${sumList(def, totals.sums)} FROM ${from(def)}${printWhere(def, totals.where, params)}`,
    values: params.values,
  };
}

export function buildTotalSql(def: SqlGridDef, query: QueryState): SqlQuery {
  return printTotalsSql(def, buildTotalsQuery(def, query));
}

// An empty text is as blank as a missing value, so it joins the blank bucket.
function bucketOf(def: SqlGridDef, key: BucketKey): string {
  const name = column(requireField(def, key.field).key);
  return key.emptyIsBlank ? `NULLIF(${name}, '')` : name;
}

// A tie on count is broken by the bucket in the field's own sort order, as a sort on that field orders it.
function printBucketOrder(
  def: SqlGridDef,
  key: BucketKey,
  order: BucketOrder[],
): string {
  const value = ordered(requireField(def, key.field), bucketOf(def, key));
  return order
    .map((item) => {
      const direction = printDirection(item.direction);
      if (item.by === "count") {
        return `count(*) ${direction}`;
      }
      const nulls = item.direction === "asc" ? "LAST" : "FIRST";
      return `${value} ${direction} NULLS ${nulls}`;
    })
    .join(", ");
}

export function printFacetSql(def: SqlGridDef, facets: FacetsQuery): SqlQuery {
  const params = new Params();
  const bucket = bucketOf(def, facets.field);
  return {
    text: `SELECT ${bucket}::text AS value, count(*)::float8 AS count${sumList(def, facets.sums)} FROM ${from(def)}${printWhere(def, facets.where, params)} GROUP BY ${bucket} ORDER BY ${printBucketOrder(def, facets.field, facets.order)}`,
    values: params.values,
  };
}

export function buildFacetSql(
  def: SqlGridDef,
  query: QueryState,
  key: string,
): SqlQuery {
  return printFacetSql(def, buildFacetsQuery(def, query, key));
}

function labelOf(def: SqlGridDef, key: BucketKey): string | null {
  return key.label
    ? `min(${column(requireField(def, key.label).key)}::text ${TEXT_ORDER})`
    : null;
}

export function printGroupSql(def: SqlGridDef, groups: GroupsQuery): SqlQuery {
  const params = new Params();
  const bucket = bucketOf(def, groups.by);
  const label = labelOf(def, groups.by);
  return {
    text: `SELECT ${bucket}::text AS value${label ? `, ${label} AS label` : ""}, count(*)::float8 AS count${sumList(def, groups.sums)} FROM ${from(def)}${printWhere(def, groups.where, params)} GROUP BY ${bucket} ORDER BY ${printBucketOrder(def, groups.by, groups.order)} LIMIT ${groups.limit + 1}`,
    values: params.values,
  };
}

export function buildGroupSql(def: SqlGridDef, query: QueryState): SqlQuery {
  return printGroupSql(def, buildGroupsQuery(def, query));
}

export interface SqlLookup {
  relation: string;
  value: string;
  label: string;
}

// A value with no lookup relation is read off the grid's own relation, labelled by the field's lookup label, each value once with its smallest label.
export function printOptionsSql(
  def: SqlGridDef,
  options: OptionsQuery,
  lookup: SqlLookup | null,
): SqlQuery {
  const field = requireField(def, options.field);
  const relation = identifier(lookup?.relation ?? def.relation);
  const value = `o.${identifier(lookup?.value ?? options.field)}`;
  const label = `o.${identifier(lookup?.label ?? options.label)}`;
  const params = new Params();
  const asked =
    options.values === null
      ? ""
      : ` AND ${value} = ANY(${params.addList(
          options.values.map((item) => normalizeOperand(field, item)),
          field,
        )})`;
  const matched =
    options.match === null
      ? ""
      : ` AND ${label}::text ILIKE ${likePlace(params, "contains", options.match)}`;
  const present = (name: string) =>
    `${name} IS NOT NULL AND ${name}::text <> ''`;
  const labelled = label === value ? "" : ` AND ${present(label)}`;
  const listed = `SELECT ${value}::text AS value, min(${label}::text ${TEXT_ORDER}) AS label FROM ${relation} o WHERE ${present(value)}${labelled}${asked}${matched} GROUP BY ${value}`;
  return {
    text: `SELECT * FROM (${listed}) options ORDER BY options.label ${TEXT_ORDER}, options.value ${TEXT_ORDER} LIMIT ${options.limit}`,
    values: params.values,
  };
}

export function toPageResult(
  def: SqlGridDef,
  query: QueryState,
  rows: GridRow[],
  limit: number,
): PageResult {
  return toPage(def, query, buildRowsQuery(def, query, limit), rows);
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
