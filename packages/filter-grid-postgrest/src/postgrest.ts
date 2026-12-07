import {
  escapeLike,
  isFieldKey,
  expandRow,
  getSortField,
  listReadFields,
  resolveKeyField,
  SourceError,
  type AndCondition,
  type BaseFieldDef,
  type BaseGridDef,
  type BucketKey,
  type BucketOrder,
  type Condition,
  type CountQuery,
  type ExportQuery,
  type FacetsQuery,
  type GroupsQuery,
  type LaneCountsQuery,
  type LaneRowsQuery,
  type NotCondition,
  type OptionColumn,
  type OptionsQuery,
  type OrCondition,
  type RowCondition,
  type RowQuery,
  type RowsQuery,
  type TextCondition,
  type TotalsQuery,
} from "@kikstart/filter-grid";

export interface PostgrestOrder {
  column: string;
  ascending: boolean;
  nullsFirst: boolean;
}

export interface PostgrestEmbed {
  name: string;
  where: string | null;
  order: PostgrestOrder[];
  limit: number | null;
}

export interface PostgrestRead {
  relation?: string;
  select: string;
  where: string | null;
  order: PostgrestOrder[];
  limit: number | null;
  embed?: PostgrestEmbed;
}

export interface PostgrestLanes {
  relation: string;
  value: string;
}

export function column(name: string): string {
  if (!isFieldKey(name)) {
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

// PostgREST reads every * in a like pattern as a wildcard and has no escape for it, so a text match holding one cannot be literal and is refused.
function likePattern({ value, before, after }: TextCondition): string {
  if (value.includes("*")) {
    throw new SourceError("unsupported_character", { character: "*" });
  }
  return quote(`${before ? "*" : ""}${escapeLike(value)}${after ? "*" : ""}`);
}

function and(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `and(${parts.join(",")})`;
}

function or(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `or(${parts.join(",")})`;
}

function requireField(def: BaseGridDef, key: string): BaseFieldDef {
  const field = getSortField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  return field;
}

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
    case "text":
      return `${name}.${not}ilike.${likePattern(condition)}`;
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
  conditions: (Condition | null)[],
): string[] {
  return conditions.flatMap((condition) => {
    if (condition === null) {
      return [];
    }
    const parts = condition.type === "and" ? condition.conditions : [condition];
    return parts.map((part) => printTerm(def, part));
  });
}

export function printWhere(
  def: BaseGridDef,
  ...conditions: (Condition | null)[]
): string | null {
  const parts = [...new Set(printConditions(def, conditions))];
  return parts.length === 0 ? null : and(parts);
}

export function selectColumns(def: BaseGridDef): string {
  return listReadFields(def)
    .map((field) => column(field.key))
    .join(",");
}

// A text column orders by its own collation, which PostgREST cannot override, so the application declares a sortable text column COLLATE pg_c_utf8.
function printOrderedRead(
  def: BaseGridDef,
  rows: RowsQuery,
  limit: number,
): PostgrestRead {
  return {
    select: selectColumns(def),
    where: printWhere(def, rows.where, rows.after),
    order: rows.order.map((term) => ({
      column: column(requireField(def, term.field).key),
      ascending: term.direction === "asc",
      nullsFirst: term.nulls === "first",
    })),
    limit,
  };
}

export function printRowsRead(
  def: BaseGridDef,
  rows: RowsQuery,
): PostgrestRead {
  return printOrderedRead(def, rows, rows.limit + 1);
}

// An export reads every row in one request, which the Data API's maximum rows of 10,000 allows at the ceiling.
export function printExportRead(
  def: BaseGridDef,
  exported: ExportQuery,
): PostgrestRead {
  return printOrderedRead(def, exported.rows, exported.rows.limit);
}

const LANE_ROWS = "rows";

// PostgREST limits rows per parent only in an embedded resource, so every lane's page is one read of the lane relation, each lane embedding its own ordered page of the grid relation through the lane column's foreign key.
export function printLaneRowsRead(
  def: BaseGridDef,
  laneRows: LaneRowsQuery,
  lanes: PostgrestLanes,
  relation: string,
): PostgrestRead {
  const rows = printRowsRead(def, { ...laneRows, after: null });
  const value = column(lanes.value);
  return {
    relation: lanes.relation,
    select: `lane:${value},${LANE_ROWS}:${column(relation)}(${rows.select})`,
    where: `${value}.in.${list(laneRows.lanes)}`,
    order: [],
    limit: null,
    embed: {
      name: LANE_ROWS,
      where: rows.where,
      order: rows.order,
      limit: rows.limit,
    },
  };
}

export function printRowRead(def: BaseGridDef, row: RowQuery): PostgrestRead {
  return {
    select: selectColumns(def),
    where: printWhere(def, row.where),
    order: [],
    limit: 1,
  };
}

export function printCountRead(
  def: BaseGridDef,
  counted: CountQuery,
): PostgrestRead {
  return {
    select: column(resolveKeyField(def)),
    where: printWhere(def, counted.where),
    order: [],
    limit: 0,
  };
}

export function sumAlias(field: string): string {
  return `${column(field)}_sum`;
}

function sumList(sums: string[]): string[] {
  return sums.map((key) => `${sumAlias(key)}:${column(key)}.sum()`);
}

export function printTotalsRead(
  def: BaseGridDef,
  totals: TotalsQuery,
): PostgrestRead {
  return {
    select: ["count()", ...sumList(totals.sums)].join(","),
    where: printWhere(def, totals.where),
    order: [],
    limit: null,
  };
}

export function printLaneCountsRead(
  def: BaseGridDef,
  counts: LaneCountsQuery,
): PostgrestRead {
  return {
    select: `lane:${column(counts.lane)},count()`,
    where: printWhere(def, counts.where),
    order: [],
    limit: null,
  };
}

// PostgREST groups by the column as it is, so a facet's null and empty buckets arrive apart and the source merges them.
export function printFacetRead(
  def: BaseGridDef,
  facets: FacetsQuery,
): PostgrestRead {
  return {
    select: [
      `value:${column(facets.field.field)}`,
      "count()",
      ...sumList(facets.sums),
    ].join(","),
    where: printWhere(def, facets.where),
    order: [],
    limit: null,
  };
}

function labelColumn(key: BucketKey): string[] {
  return key.label ? [`label:${column(key.label)}.min()`] : [];
}

const BLANK_TEXT = '""';

function blankTerm(key: BucketKey): string {
  const name = column(key.field);
  return key.emptyIsBlank
    ? `or(${name}.is.null,${name}.eq.${BLANK_TEXT})`
    : `${name}.is.null`;
}

function presentTerm(key: BucketKey): string {
  const name = column(key.field);
  return key.emptyIsBlank
    ? `and(${name}.not.is.null,${name}.neq.${BLANK_TEXT})`
    : `${name}.not.is.null`;
}

function withTerm(where: string | null, term: string): string {
  return where === null ? term : and([where, term]);
}

function printBucketOrder(
  key: BucketKey,
  order: BucketOrder[],
): PostgrestOrder[] {
  return order.map((item) => ({
    column: item.by === "count" ? "count" : column(key.field),
    ascending: item.direction === "asc",
    nullsFirst: item.by === "value" && item.nulls === "first",
  }));
}

// PostgREST orders by the count() aggregate and cuts with limit, so the database counts, orders and keeps the largest groups; the blank rows are read apart, since null and empty text are one bucket that PostgREST would count as two.
export function printGroupRead(
  def: BaseGridDef,
  groups: GroupsQuery,
): PostgrestRead {
  const where = printWhere(def, groups.where);
  return {
    select: [
      `value:${column(groups.by.field)}`,
      ...labelColumn(groups.by),
      "count()",
      ...sumList(groups.sums),
    ].join(","),
    where: withTerm(where, presentTerm(groups.by)),
    order: printBucketOrder(groups.by, groups.order),
    limit: groups.limit + 1,
  };
}

export function printBlankGroupRead(
  def: BaseGridDef,
  groups: GroupsQuery,
): PostgrestRead {
  return {
    select: [
      ...labelColumn(groups.by),
      "count()",
      ...sumList(groups.sums),
    ].join(","),
    where: withTerm(printWhere(def, groups.where), blankTerm(groups.by)),
    order: [],
    limit: null,
  };
}

export interface PostgrestLookup {
  relation: string;
  value: string;
  label: string;
}

// PostgREST cannot order by a min() label, so a field labelled by another column reads its options from a lookup relation with one row per value.
export function printOptionsRead(
  def: BaseGridDef,
  options: OptionsQuery,
  lookup: PostgrestLookup | null,
): PostgrestRead {
  if (lookup === null && options.label !== options.field) {
    throw new SourceError("no_option_lookup", { field: options.field });
  }
  const names: Record<OptionColumn, string> = {
    value: column(lookup?.value ?? options.field),
    label: column(lookup?.label ?? options.label),
  };
  const columns = [...new Set(options.order.map((name) => names[name]))];
  return {
    relation: lookup?.relation,
    select:
      lookup === null
        ? `value:${names.value},count()`
        : `value:${names.value},label:${names.label}`,
    where: printWhere(def, renameColumns(options.where, names)),
    order: columns.map((name) => ({
      column: name,
      ascending: true,
      nullsFirst: false,
    })),
    limit: options.limit,
  };
}

function renameColumns(
  condition: Condition,
  names: Record<string, string>,
): Condition {
  switch (condition.type) {
    case "and":
    case "or":
      return {
        ...condition,
        conditions: condition.conditions.map((part) =>
          renameColumns(part, names),
        ),
      };
    case "not":
      return {
        ...condition,
        condition: renameColumns(condition.condition, names),
      };
    case "row":
      return {
        ...condition,
        fields: condition.fields.map((field) => names[field] ?? field),
      };
    default:
      return { ...condition, field: names[condition.field] ?? condition.field };
  }
}
