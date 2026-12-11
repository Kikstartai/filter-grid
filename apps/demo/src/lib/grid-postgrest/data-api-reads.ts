import {
  getField,
  toDecimal,
  toGroupsResult,
  toSumNumbers,
  ZERO,
  type DecimalSums,
  type FieldOption,
  type GridRow,
  type GroupBucket,
  type GroupsResult,
  type BaseGridDef,
  type LaneCount,
  type LanePage,
  type LanesAnswer,
  type LanesRequest,
  type OptionSearch,
  type PageResult,
  type QueryState,
  type RowsAnswer,
  type RowsRequest,
  type SummaryIncludes,
  type Summary,
  type TotalResult,
  buildCountQuery,
  buildGroupsQuery,
  buildLaneCountsQuery,
  buildLaneRowsQuery,
  buildOptionsQuery,
  buildRowQuery,
  buildRowsQuery,
  buildTotalsQuery,
  selectOptions,
  toBucketValue,
  toLaneCounts,
  toLanePages,
  toPageResult,
  toLanesAnswer,
  toTotalResults,
  type BucketKey,
} from "@kikstart/filter-grid";
import { buildKeysetCondition } from "@/lib/grid-query";

import { runRead, type PostgrestClient } from "./data-api-client";
import {
  column,
  printBlankGroupRead,
  printCountRead,
  printGroupRead,
  printLaneCountsRead,
  printLaneRowsRead,
  printOptionsRead,
  printRowRead,
  printRowsRead,
  printTotalsRead,
  sumAlias,
  type PostgrestLanes,
  type PostgrestLookup,
} from "./postgrest";

type AggregateRow = Record<string, string | number | boolean | null | string[]>;

interface LaneRowsRow {
  lane: string;
  rows: GridRow[] | null;
}

interface Bucket extends Omit<GroupBucket, "sums"> {
  sums: DecimalSums;
}

function readSums(sums: string[], row: AggregateRow): DecimalSums {
  return Object.fromEntries(
    sums.map((field) => [field, toDecimal(row[sumAlias(field)]) ?? ZERO]),
  );
}

function readLabel(value: unknown): string | null {
  return value === undefined || value === null ? null : String(value);
}

function toBucket(key: BucketKey, sums: string[], row: AggregateRow): Bucket {
  return {
    value: toBucketValue(key, row.value),
    raw: row.value,
    label: readLabel(row.label),
    count: Number(row.count),
    sums: readSums(sums, row),
  };
}

export interface DataApiTransitions {
  table: string;
  from: string;
  to: string;
}

export interface DataApiLanes extends PostgrestLanes {
  transitions?: DataApiTransitions;
}

async function readPage(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  query: QueryState,
  limit: number,
  signal: AbortSignal,
): Promise<PageResult> {
  if (limit === 0) {
    return { rows: [], nextCursor: null };
  }
  const asked = buildRowsQuery(def, query, limit, buildKeysetCondition);
  const response = await runRead<GridRow[]>(
    dataApi,
    table,
    printRowsRead(def, asked),
    signal,
  );
  return toPageResult(def, query, asked, response.data ?? []);
}

// A planned estimate can be far from the true count, so the count is exact; the statement timeout bounds it.
async function readCount(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  query: QueryState,
  signal: AbortSignal,
): Promise<number> {
  const response = await runRead(
    dataApi,
    table,
    printCountRead(def, buildCountQuery(def, query)),
    signal,
    "exact",
  );
  return response.count ?? 0;
}

async function readTotals(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  query: QueryState,
  signal: AbortSignal,
): Promise<TotalResult[]> {
  const totalled = buildTotalsQuery(def, query);
  const response = await runRead<AggregateRow[]>(
    dataApi,
    table,
    printTotalsRead(def, totalled),
    signal,
  );
  const [row = { count: 0 }] = response.data ?? [];
  return toTotalResults(
    totalled,
    toSumNumbers(readSums(totalled.sums, row)),
    Number(row.count),
  );
}

async function readSummary(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  query: QueryState,
  { includeCount, includeTotals }: SummaryIncludes,
  signal: AbortSignal,
): Promise<Summary> {
  const [count, totals] = await Promise.all([
    includeCount ? readCount(dataApi, table, def, query, signal) : undefined,
    includeTotals ? readTotals(dataApi, table, def, query, signal) : undefined,
  ]);
  return {
    ...(count === undefined ? {} : { count }),
    ...(totals === undefined ? {} : { totals }),
  };
}

// PostgREST cannot group nulls with empty text, so the blank bucket is a second read beside the grouped one.
async function readGroups(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  query: QueryState,
  signal: AbortSignal,
): Promise<GroupsResult> {
  const grouped = buildGroupsQuery(def, query);
  const field = getField(def, grouped.by.field);
  const [present, blank] = await Promise.all([
    runRead<AggregateRow[]>(
      dataApi,
      table,
      printGroupRead(def, grouped),
      signal,
    ),
    grouped.by.emptyIsBlank || field?.nullable
      ? runRead<AggregateRow[]>(
          dataApi,
          table,
          printBlankGroupRead(def, grouped),
          signal,
        )
      : null,
  ]);
  const buckets = (present.data ?? []).map((row) =>
    toBucket(grouped.by, grouped.sums, row),
  );
  const [blankRow] = blank?.data ?? [];
  if (blankRow && Number(blankRow.count) > 0) {
    buckets.push(
      toBucket(grouped.by, grouped.sums, { ...blankRow, value: null }),
    );
  }
  return toGroupsResult(
    grouped,
    field,
    buckets.map((bucket) => ({ ...bucket, sums: toSumNumbers(bucket.sums) })),
  );
}

// The rows or the group level the request asks for, and beside it, in parallel, the count and totals it wants.
export async function dataApiRows(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  { limit, includeCount, includeTotals, ...query }: RowsRequest,
  signal: AbortSignal,
): Promise<RowsAnswer> {
  const [answer, summary] = await Promise.all([
    query.group.length > 0
      ? readGroups(dataApi, table, def, query, signal)
      : readPage(dataApi, table, def, query, limit, signal),
    readSummary(
      dataApi,
      table,
      def,
      query,
      { includeCount, includeTotals },
      signal,
    ),
  ]);
  return { ...answer, ...summary };
}

export async function dataApiRow(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  key: string,
  signal: AbortSignal,
): Promise<GridRow | null> {
  const response = await runRead<GridRow[]>(
    dataApi,
    table,
    printRowRead(def, buildRowQuery(def, key)),
    signal,
  );
  return response.data?.[0] ?? null;
}

async function readLaneCounts(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  query: QueryState,
  lanes: string[],
  signal: AbortSignal,
): Promise<LaneCount[]> {
  const counted = buildLaneCountsQuery(def, query, lanes);
  const response = await runRead<AggregateRow[]>(
    dataApi,
    table,
    printLaneCountsRead(def, counted),
    signal,
  );
  return toLaneCounts(
    counted,
    new Map(
      (response.data ?? []).map((row) => [String(row.lane), Number(row.count)]),
    ),
  );
}

async function readLaneRows(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  lanes: DataApiLanes,
  query: QueryState,
  asked: string[],
  limit: number,
  signal: AbortSignal,
): Promise<LanePage[]> {
  const paged = buildLaneRowsQuery(def, query, asked, limit);
  const response = await runRead<LaneRowsRow[]>(
    dataApi,
    table,
    printLaneRowsRead(def, paged, lanes, table),
    signal,
  );
  return toLanePages(
    def,
    query,
    paged,
    new Map(
      (response.data ?? []).map((row) => [String(row.lane), row.rows ?? []]),
    ),
  );
}

async function readTransitions(
  dataApi: PostgrestClient,
  transitions: DataApiTransitions,
  signal: AbortSignal,
): Promise<[string, string][]> {
  const response = await runRead<GridRow[]>(
    dataApi,
    transitions.table,
    {
      select: `${column(transitions.from)},${column(transitions.to)}`,
      where: null,
      order: [],
      limit: null,
    },
    signal,
  );
  return (response.data ?? []).map((row) => [
    String(row[transitions.from]),
    String(row[transitions.to]),
  ]);
}

// Every lane's first page is one read with the grid embedded under the lane table; the counts and the transitions, when asked, are read beside it.
export async function dataApiLanes(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  lanes: DataApiLanes,
  {
    lanes: asked,
    limit,
    includeCounts,
    includeTransitions,
    ...query
  }: LanesRequest,
  signal: AbortSignal,
): Promise<LanesAnswer> {
  const [pages, counts, transitions] = await Promise.all([
    limit === 0
      ? []
      : readLaneRows(dataApi, table, def, lanes, query, asked, limit, signal),
    includeCounts
      ? readLaneCounts(dataApi, table, def, query, asked, signal)
      : null,
    includeTransitions && lanes.transitions
      ? readTransitions(dataApi, lanes.transitions, signal)
      : null,
  ]);
  return toLanesAnswer(asked, pages, counts, transitions);
}

export async function dataApiOptions(
  dataApi: PostgrestClient,
  table: string,
  def: BaseGridDef,
  lookups: Record<string, PostgrestLookup>,
  field: string,
  search: OptionSearch,
  signal: AbortSignal,
): Promise<FieldOption[]> {
  const asked = buildOptionsQuery(def, field, search);
  if (asked.fixed) {
    return selectOptions(asked, asked.fixed);
  }
  const lookup = Object.hasOwn(lookups, field) ? lookups[field] : null;
  const response = await runRead<GridRow[]>(
    dataApi,
    table,
    printOptionsRead(def, asked, lookup),
    signal,
  );
  return (response.data ?? []).map((row) => ({
    value: String(row.value),
    label: String(row.label ?? row.value),
  }));
}
