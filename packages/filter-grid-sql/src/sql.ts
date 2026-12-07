import {
  buildCountQuery,
  buildFacetsQuery,
  buildGroupsQuery,
  buildRowsQuery,
  buildTotalsQuery,
  escapeLike,
  getField,
  getSortField,
  holdsText,
  isCombineOr,
  isNumberType,
  listReadFields,
  resolveKeyField,
  SourceError,
  toPageResult as toPage,
  type BaseFieldDef,
  type BucketKey,
  type BucketOrder,
  type CompareOp,
  type Condition,
  type CountQuery,
  type ExportQuery,
  type FacetsQuery,
  type FieldType,
  type GridRow,
  type GroupsQuery,
  type LaneCountsQuery,
  type LaneRowsQuery,
  type OptionsQuery,
  type OrderTerm,
  type PageResult,
  type QueryState,
  type RowsQuery,
  type TextCondition,
  type TotalsQuery,
} from "@kikstart/filter-grid";

import type { SqlGridDef } from "./sql-def.ts";

export type SqlValue = string | (string | null)[] | null;

export interface SqlQuery {
  text: string;
  values: SqlValue[];
}

const IDENTIFIER_MAX_LENGTH = 63;

const HASH_LENGTH = 8;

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

const PLAIN_NAME = /^[a-z_][a-z0-9_]*$/;

// A name standing alone is always double-quoted, as the driver's escapeIdentifier quotes it, so a reserved word, a capital or a space names what it says.
export function quoteName(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

// A column after a table alias or AS may be any keyword in Postgres, so only a name that is not plain needs quoting there.
export function identifier(name: string): string {
  return PLAIN_NAME.test(name) ? name : quoteName(name);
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
  return shortenIdentifier(`${field}_sum`);
}

function column(name: string): string {
  return `${TABLE_ALIAS}.${identifier(name)}`;
}

function from(def: SqlGridDef): string {
  return `${quoteName(def.relation)} ${TABLE_ALIAS}`;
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

function likePlace(params: Params, text: TextCondition): string {
  const before = text.before ? "%" : "";
  const after = text.after ? "%" : "";
  return params.sharePattern(`${before}${escapeLike(text.value)}${after}`);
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
      return `${column(condition.field)} NOT ILIKE ${likePlace(params, condition)}`;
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
      return `${column(condition.field)} ILIKE ${likePlace(params, condition)}`;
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

export function printCountSql(def: SqlGridDef, count: CountQuery): SqlQuery {
  const params = new Params();
  const where = printWhere(def, count.where, params);
  return {
    text: `SELECT count(*)::float8 AS count FROM ${from(def)}${where}`,
    values: params.values,
  };
}

// An export counts one row past its limit, enough to know it is too large without counting every row.
export function printExportCountSql(
  def: SqlGridDef,
  exported: ExportQuery,
): SqlQuery {
  const params = new Params();
  const where = printWhere(def, exported.count.where, params);
  return {
    text: `SELECT count(*)::float8 AS count FROM (SELECT 1 FROM ${from(def)}${where} LIMIT ${exported.rows.limit + 1}) bounded`,
    values: params.values,
  };
}

interface LaneWhere {
  lanes: string;
  where: string;
}

function printLaneWhere(
  def: SqlGridDef,
  query: LaneRowsQuery,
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

export function printLaneCountsSql(
  def: SqlGridDef,
  counts: LaneCountsQuery,
): SqlQuery {
  const params = new Params();
  const lane = column(requireField(def, counts.lane).key);
  const where = whereClause(printClauses(def, counts.where, params));
  return {
    text: `SELECT ${lane}::text AS lane, count(*)::float8 AS count FROM ${from(def)}${where} GROUP BY ${lane}`,
    values: params.values,
  };
}

export function buildCountSql(def: SqlGridDef, query: QueryState): SqlQuery {
  return printCountSql(def, buildCountQuery(def, query));
}

function sumList(def: SqlGridDef, sums: string[]): string {
  return sums
    .map(
      (key) =>
        `, coalesce(sum(${column(requireField(def, key).key)}), 0)::float8 AS ${identifier(sumColumn(key))}`,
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

const EACH_ALIAS = "e";

// An empty text is as blank as a missing value, so it joins the blank bucket; a list field's bucket is each value it holds.
function bucketOf(def: SqlGridDef, key: BucketKey): string {
  if (key.each) {
    return `${EACH_ALIAS}.value`;
  }
  const name = column(requireField(def, key.field).key);
  return key.emptyIsBlank ? `NULLIF(${name}, '')` : name;
}

// A row joins once per distinct non-null value its list holds, and once with no value when it holds none, so it counts in each of its buckets as the memory source does.
function eachOf(def: SqlGridDef, key: BucketKey): string {
  if (!key.each) {
    return "";
  }
  const name = column(requireField(def, key.field).key);
  return ` LEFT JOIN LATERAL (SELECT DISTINCT v::text AS value FROM unnest(${name}) AS v WHERE v IS NOT NULL) ${EACH_ALIAS} ON true`;
}

// A tie on count is broken by the bucket in the field's own sort order, as a sort on that field orders it.
function printBucketOrder(
  def: SqlGridDef,
  key: BucketKey,
  order: BucketOrder[],
): string {
  const value = key.each
    ? `${bucketOf(def, key)} ${TEXT_ORDER}`
    : ordered(requireField(def, key.field), bucketOf(def, key));
  return order
    .map((item) => {
      const direction = printDirection(item.direction);
      if (item.by === "count") {
        return `count(*) ${direction}`;
      }
      const nulls = item.nulls === "last" ? "LAST" : "FIRST";
      return `${value} ${direction} NULLS ${nulls}`;
    })
    .join(", ");
}

export function printFacetSql(def: SqlGridDef, facets: FacetsQuery): SqlQuery {
  const params = new Params();
  const bucket = bucketOf(def, facets.field);
  return {
    text: `SELECT ${bucket}::text AS value, count(*)::float8 AS count${sumList(def, facets.sums)} FROM ${from(def)}${eachOf(def, facets.field)}${printWhere(def, facets.where, params)} GROUP BY ${bucket} ORDER BY ${printBucketOrder(def, facets.field, facets.order)}`,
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

// The option row's two columns are read off the lookup relation or the grid's own, under the names core's condition gives them; Postgres flattens the subquery, so each column keeps its index.
export function printOptionsSql(
  def: SqlGridDef,
  options: OptionsQuery,
  lookup: SqlLookup | null,
): SqlQuery {
  const relation = quoteName(lookup?.relation ?? def.relation);
  const value = `o.${identifier(lookup?.value ?? options.field)}`;
  const label = `o.${identifier(lookup?.label ?? options.label)}`;
  const rows = `(SELECT ${value} AS value, ${label}::text AS label FROM ${relation} o) ${TABLE_ALIAS}`;
  const params = new Params();
  const where = printWhere(
    { ...def, fields: options.columns },
    options.where,
    params,
  );
  const listed = `SELECT ${column("value")}::text AS value, min(${column("label")} ${TEXT_ORDER}) AS label FROM ${rows}${where} GROUP BY ${column("value")}`;
  const order = options.order
    .map((name) => `options.${name} ${TEXT_ORDER}`)
    .join(", ");
  return {
    text: `SELECT * FROM (${listed}) options ORDER BY ${order} LIMIT ${options.limit}`,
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
