import { compareCellValues, readCellValue } from "./cell-value.ts";
import {
  all,
  buildKeysetCondition,
  buildOptionCondition,
  buildQueryCondition,
  listOptionFields,
  type Condition,
} from "./condition.ts";
import { listExportFields } from "./csv.ts";
import { createConditionTest } from "./match-row.ts";
import type {
  CountResult,
  LaneCount,
  LanePage,
  OptionSearch,
  PageResult,
  TotalResult,
} from "./data-source.ts";
import {
  getField,
  holdsText,
  isManualOrderField,
  listFacetFields,
  listTotalFields,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldOption,
  type GridRow,
  type GridValue,
  type SortDirection,
} from "./grid-def.ts";
import {
  listOrderTerms,
  toNextCursor,
  validateRead,
  type NullsPlacement,
  type OrderTerm,
} from "./paging.ts";
import { SourceError } from "./problems.ts";
import type { QueryState } from "./query-state.ts";
import { compareText } from "./text-order.ts";

export const COUNT_CAP = 10_000;
export const PAGE_LIMIT_DEFAULT = 200;
export const PAGE_LIMIT_MAX = 1000;
export const EXPORT_CEILING = COUNT_CAP;
export const GROUP_LIMIT = 200;
export const OPTION_LIMIT = 20;
export const OPTION_MIN_LENGTH = 2;
export const OPTION_MAX_LENGTH = 80;
export const BLANK_GROUP = "_empty";

export interface CountOrder {
  by: "count";
  direction: SortDirection;
}

export interface ValueOrder {
  by: "value";
  direction: SortDirection;
  nulls: NullsPlacement;
}

export type BucketOrder = CountOrder | ValueOrder;

// Groups and facets rank the largest first, ties by value in the field's own sort order, the blank bucket after every value.
export const GROUP_KEEP_ORDER: BucketOrder[] = [
  { by: "count", direction: "desc" },
  { by: "value", direction: "asc", nulls: "last" },
];

export interface BucketKey {
  field: string;
  label: string | null;
  emptyIsBlank: boolean;
  each: boolean;
}

export interface RowsQuery {
  where: Condition;
  order: OrderTerm[];
  after: Condition | null;
  limit: number;
}

export interface CountQuery {
  where: Condition;
  cap: number | null;
}

export interface LaneCountsQuery {
  where: Condition;
  lane: string;
  lanes: string[];
  cap: number;
}

export interface LaneRowsQuery {
  where: Condition;
  lane: string;
  lanes: string[];
  order: OrderTerm[];
  limit: number;
}

export interface TotalsQuery {
  where: Condition;
  sums: string[];
}

export interface FacetsQuery {
  where: Condition;
  field: BucketKey;
  sums: string[];
  order: BucketOrder[];
}

export interface GroupsQuery {
  where: Condition;
  by: BucketKey;
  sums: string[];
  order: BucketOrder[];
  limit: number;
}

export type OptionColumn = "label" | "value";

// Option rows are ordered by label, then value, each as text in text order.
export const OPTION_ORDER: OptionColumn[] = ["label", "value"];

// An option row's columns are value and label, read off the field and its label column (or a lookup relation's), and where and order name only those.
export interface OptionsQuery {
  field: string;
  label: string;
  columns: BaseFieldDef[];
  where: Condition;
  order: OptionColumn[];
  fixed: FieldOption[] | null;
  limit: number;
}

export interface ExportQuery {
  count: CountQuery;
  rows: RowsQuery;
  fields: BaseFieldDef[];
}

function readWhere(def: BaseGridDef, query: QueryState): Condition {
  const problem = validateRead(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return buildQueryCondition(def, { ...query, group: [], cursor: null });
}

function listSums(def: BaseGridDef): string[] {
  return listTotalFields(def).map((field) => field.key);
}

function toBucketKey(def: BaseGridDef, key: string): BucketKey {
  const field = getField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  return {
    field: key,
    label: field.lookup?.labelField ?? null,
    emptyIsBlank: holdsText(field),
    each: field.type === "array",
  };
}

export function clampPageLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit < 1) {
    return PAGE_LIMIT_DEFAULT;
  }
  return Math.min(Math.floor(limit), PAGE_LIMIT_MAX);
}

export function buildRowsQuery(
  def: BaseGridDef,
  query: QueryState,
  limit: number,
): RowsQuery {
  return {
    where: readWhere(def, query),
    order: listOrderTerms(def, query),
    after: buildKeysetCondition(def, query),
    limit: clampPageLimit(limit),
  };
}

export function buildCountQuery(
  def: BaseGridDef,
  query: QueryState,
  exact = false,
): CountQuery {
  return { where: readWhere(def, query), cap: exact ? null : COUNT_CAP };
}

interface LaneWhere {
  where: Condition;
  lane: string;
  lanes: string[];
}

// The lanes asked for take the place of the query's own filter on the lane field and are ANDed with the rest, so one request answers every lane under the query's other filters, Match any among them included.
function readLaneWhere(
  def: BaseGridDef,
  query: QueryState,
  lanes: string[],
  feature: "laneCounts" | "laneRows",
): LaneWhere {
  const lane = def.laneField;
  if (lane === undefined || !getField(def, lane)) {
    throw new SourceError("unsupported", { feature });
  }
  const asked = [...new Set(lanes)];
  return {
    where: all([
      readWhere(def, {
        ...query,
        filters: query.filters.filter((filter) => filter.field !== lane),
      }),
      readWhere(def, {
        ...query,
        filters: [{ field: lane, op: "in", values: asked }],
        search: null,
      }),
    ]),
    lane,
    lanes: asked,
  };
}

// Every lane is counted in one request, each capped as every count is.
export function buildLaneCountsQuery(
  def: BaseGridDef,
  query: QueryState,
  lanes: string[],
): LaneCountsQuery {
  return { ...readLaneWhere(def, query, lanes, "laneCounts"), cap: COUNT_CAP };
}

// Every lane's first page is read in one request, each lane ordered and cut as its own rows query would be.
export function buildLaneRowsQuery(
  def: BaseGridDef,
  query: QueryState,
  lanes: string[],
  limit: number,
): LaneRowsQuery {
  return {
    ...readLaneWhere(def, query, lanes, "laneRows"),
    order: listOrderTerms(def, query),
    limit: clampPageLimit(limit),
  };
}

// A source reads one row past the limit in each lane, so each lane's page carries the cursor its own rows query would give.
export function toLanePages(
  def: BaseGridDef,
  query: QueryState,
  laneRows: LaneRowsQuery,
  fetched: Map<string, GridRow[]>,
): LanePage[] {
  return laneRows.lanes.map((lane) => ({
    lane,
    ...toPageResult(def, query, laneRows, fetched.get(lane) ?? []),
  }));
}

// A source answers every lane asked for, a lane with no rows as zero.
export function toLaneCounts(
  query: LaneCountsQuery,
  counted: Map<string, number>,
): LaneCount[] {
  return query.lanes.map((lane) => ({
    lane,
    ...toCountResult(counted.get(lane) ?? 0, query.cap),
  }));
}

export function buildTotalsQuery(
  def: BaseGridDef,
  query: QueryState,
): TotalsQuery {
  return { where: readWhere(def, query), sums: listSums(def) };
}

// A facet request names the fields its panels show, kept in the def's order; a field without options has no facet.
export function listFacetQueryFields(
  def: BaseGridDef,
  fields: string[],
): string[] {
  const facetable = listFacetFields(def).map((field) => field.key);
  const stray = fields.find((key) => !facetable.includes(key));
  if (stray !== undefined) {
    throw new SourceError("unknown_field", { field: stray });
  }
  return facetable.filter((key) => fields.includes(key));
}

// Each field is counted under the other filters and never its own, so a facet shows what picking another of its values would give.
export function buildFacetsQuery(
  def: BaseGridDef,
  query: QueryState,
  key: string,
): FacetsQuery {
  const field = toBucketKey(def, key);
  return {
    where: readWhere(def, {
      ...query,
      filters: query.filters.filter((filter) => filter.field !== key),
    }),
    field,
    sums: listSums(def),
    order: GROUP_KEEP_ORDER,
  };
}

export function buildGroupsQuery(
  def: BaseGridDef,
  query: QueryState,
): GroupsQuery {
  if (query.group.length === 0) {
    throw new SourceError("invalid_value", { field: "group" });
  }
  return {
    where: readWhere(def, query),
    by: toBucketKey(def, query.group[0]),
    sums: listSums(def),
    order: GROUP_KEEP_ORDER,
    limit: GROUP_LIMIT,
  };
}

// A list field's options are its declared ones: a row holds many of its values, so no single label reads off a row.
export function buildOptionsQuery(
  def: BaseGridDef,
  key: string,
  search: OptionSearch,
): OptionsQuery {
  const field = getField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  if (field.type === "array" && !field.options) {
    throw new SourceError("no_option_lookup", { field: key });
  }
  return buildFieldOptionsQuery(field, search);
}

// One field's options query, so the browser matches the options it holds by the rule every source matches by.
export function buildFieldOptionsQuery(
  field: BaseFieldDef,
  search: OptionSearch,
): OptionsQuery {
  const key = field.key;
  const text = (search.query ?? "").trim().slice(0, OPTION_MAX_LENGTH);
  const values =
    search.values === undefined ? null : [...new Set(search.values)];
  const match =
    values === null && text.length >= OPTION_MIN_LENGTH ? text : null;
  return {
    field: key,
    label: field.lookup?.labelField ?? key,
    columns: listOptionFields(field),
    where: buildOptionCondition(field, values, match),
    order: OPTION_ORDER,
    fixed: field.options ?? null,
    limit: values === null ? OPTION_LIMIT : values.length,
  };
}

export function buildExportQuery(
  def: BaseGridDef,
  query: QueryState,
  columns: string[] | null,
  ceiling: number = EXPORT_CEILING,
): ExportQuery {
  const stray = columns?.find(
    (key) => !getField(def, key) && !isManualOrderField(def, key),
  );
  if (stray !== undefined || columns?.length === 0) {
    throw new SourceError("unknown_field", { field: stray ?? "columns" });
  }
  const where = readWhere(def, query);
  const kept = Math.max(0, Math.min(Math.trunc(ceiling), EXPORT_CEILING));
  return {
    count: { where, cap: kept },
    rows: {
      where,
      order: listOrderTerms(def, query),
      after: null,
      limit: kept,
    },
    fields: listExportFields(def, columns ?? undefined),
  };
}

// A source reads one row past the limit, so whether a next page exists is known without a count.
export function toPageResult(
  def: BaseGridDef,
  query: QueryState,
  read: Pick<RowsQuery, "limit">,
  fetched: GridRow[],
): PageResult {
  const rows = fetched.slice(0, read.limit);
  const last = rows[rows.length - 1];
  return {
    rows,
    nextCursor:
      fetched.length > read.limit && last
        ? toNextCursor(def, query, last)
        : null,
  };
}

export function toTotalResults(
  query: TotalsQuery,
  sums: Record<string, number>,
  rows: number,
): TotalResult[] {
  return query.sums.map((field) => ({
    field,
    available: true,
    sum: sums[field],
    rows,
  }));
}

export function toCountResult(count: number, cap: number | null): CountResult {
  return cap === null || count <= cap
    ? { count, capped: false }
    : { count: cap, capped: true };
}

// The ceiling is the count cap, so one capped count proves an export too large before any row is read.
export function validateExportCount(
  query: ExportQuery,
  counted: CountResult,
): SourceError | null {
  return counted.capped
    ? new SourceError("export_too_large", { limit: query.rows.limit })
    : null;
}

export function toBucketValue(
  key: BucketKey,
  value: GridValue | undefined,
): string {
  if (
    value === null ||
    value === undefined ||
    (key.emptyIsBlank && value === "")
  ) {
    return BLANK_GROUP;
  }
  return String(value);
}

// A list field's row sits in the bucket of each value it holds, once however often it holds it, and a row holding none in the blank one.
export function listBucketValues(
  key: BucketKey,
  value: GridValue | undefined,
): string[] {
  if (!key.each) {
    return [toBucketValue(key, value)];
  }
  const held = Array.isArray(value)
    ? [...new Set(value.filter((item) => item !== null).map(String))]
    : [];
  return held.length > 0 ? held : [BLANK_GROUP];
}

export interface Bucket {
  value: string;
  count: number;
}

// The blank bucket stands where the term's nulls put it, whatever the direction; values compare as a sort on the field compares them.
function compareBucketValues(
  field: BaseFieldDef | null,
  key: ValueOrder,
  a: string,
  b: string,
): number {
  if (a === BLANK_GROUP || b === BLANK_GROUP) {
    const last = Number(a === BLANK_GROUP) - Number(b === BLANK_GROUP);
    return key.nulls === "last" ? last : -last;
  }
  const valued = field !== null && field.type !== "array";
  const left = valued ? readCellValue(field, a) : null;
  const right = valued ? readCellValue(field, b) : null;
  const sign = key.direction === "asc" ? 1 : -1;
  if (left === null || right === null) {
    return compareText(a, b) * sign;
  }
  return compareCellValues(left, right) * sign;
}

export function compareBuckets(
  order: BucketOrder[],
  field: BaseFieldDef | null,
): (a: Bucket, b: Bucket) => number {
  return (a, b) => {
    for (const key of order) {
      const by =
        key.by === "count"
          ? (a.count - b.count) * (key.direction === "asc" ? 1 : -1)
          : compareBucketValues(field, key, a.value, b.value);
      if (by !== 0) {
        return Math.sign(by);
      }
    }
    return 0;
  };
}

function compareOptions(
  order: OptionColumn[],
): (a: FieldOption, b: FieldOption) => number {
  return (a, b) => {
    for (const column of order) {
      const by = compareText(a[column], b[column]);
      if (by !== 0) {
        return by;
      }
    }
    return 0;
  };
}

export function createOptionTest(
  query: OptionsQuery,
): (option: FieldOption) => boolean {
  const test = createConditionTest(query.columns, query.where);
  return (option) => test({ value: option.value, label: option.label });
}

// The options an application declares, or the ones a source read off its rows, kept by the query's condition and ordered by its order.
export function selectOptions(
  query: OptionsQuery,
  candidates: FieldOption[],
): FieldOption[] {
  const kept = candidates.filter(createOptionTest(query));
  return kept.sort(compareOptions(query.order)).slice(0, query.limit);
}
