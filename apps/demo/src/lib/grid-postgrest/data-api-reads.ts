import {
  getField,
  SourceError,
  toDecimal,
  toGroupsResult,
  toSumNumbers,
  ZERO,
  type DecimalSums,
  type FieldOption,
  type GridRow,
  type GroupBucket,
  type GroupsResult,
  type LaneCount,
  type LaneCountsInput,
  type LanePage,
  type LaneRowsInput,
  type OptionSearch,
  type PageResult,
  type QueryState,
  type RowsInput,
  type TotalResult,
} from "@kikstart/filter-grid";
import {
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
  toTotalResults,
  type BucketKey,
  type GridPagination,
} from "@/lib/grid-query";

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

export async function dataApiPaginate(
  dataApi: PostgrestClient,
  config: GridPagination,
  { limit, ...query }: RowsInput,
  signal: AbortSignal,
): Promise<PageResult> {
  const def = config.grid;
  const asked = buildRowsQuery(def, query, limit);
  const response = await runRead<GridRow[]>(
    dataApi,
    config.relation,
    printRowsRead(def, asked),
    signal,
  );
  return toPageResult(def, query, asked, response.data ?? []);
}

export async function dataApiRow(
  dataApi: PostgrestClient,
  config: GridPagination,
  key: string,
  signal: AbortSignal,
): Promise<GridRow | null> {
  const def = config.grid;
  const response = await runRead<GridRow[]>(
    dataApi,
    config.relation,
    printRowRead(def, buildRowQuery(def, key)),
    signal,
  );
  return response.data?.[0] ?? null;
}

// A planned estimate can be far from the true count, so the count is exact; the statement timeout bounds it.
export async function dataApiCount(
  dataApi: PostgrestClient,
  config: GridPagination,
  query: QueryState,
  signal: AbortSignal,
): Promise<number> {
  const def = config.grid;
  const response = await runRead(
    dataApi,
    config.relation,
    printCountRead(def, buildCountQuery(def, query)),
    signal,
    "exact",
  );
  return response.count ?? 0;
}

export async function dataApiTotals(
  dataApi: PostgrestClient,
  config: GridPagination,
  query: QueryState,
  signal: AbortSignal,
): Promise<TotalResult[]> {
  const def = config.grid;
  const totalled = buildTotalsQuery(def, query);
  const response = await runRead<AggregateRow[]>(
    dataApi,
    config.relation,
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

// PostgREST cannot group nulls with empty text, so the blank bucket is a second read beside the grouped one.
export async function dataApiGroups(
  dataApi: PostgrestClient,
  config: GridPagination,
  query: QueryState,
  signal: AbortSignal,
): Promise<GroupsResult> {
  const def = config.grid;
  const grouped = buildGroupsQuery(def, query);
  const field = getField(def, grouped.by.field);
  const [present, blank] = await Promise.all([
    runRead<AggregateRow[]>(
      dataApi,
      config.relation,
      printGroupRead(def, grouped),
      signal,
    ),
    grouped.by.emptyIsBlank || field?.nullable
      ? runRead<AggregateRow[]>(
          dataApi,
          config.relation,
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

export async function dataApiLaneCounts(
  dataApi: PostgrestClient,
  config: GridPagination,
  { lanes, ...query }: LaneCountsInput,
  signal: AbortSignal,
): Promise<LaneCount[]> {
  const def = config.grid;
  const counted = buildLaneCountsQuery(def, query, lanes);
  const response = await runRead<AggregateRow[]>(
    dataApi,
    config.relation,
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

export async function dataApiLanes(
  dataApi: PostgrestClient,
  config: GridPagination,
  { lanes, limit, ...query }: LaneRowsInput,
  signal: AbortSignal,
): Promise<LanePage[]> {
  if (!config.lanes) {
    throw new SourceError("unsupported", { feature: "laneRows" });
  }
  const def = config.grid;
  const paged = buildLaneRowsQuery(def, query, lanes, limit);
  const response = await runRead<LaneRowsRow[]>(
    dataApi,
    config.relation,
    printLaneRowsRead(def, paged, config.lanes, config.relation),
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

export async function dataApiOptions(
  dataApi: PostgrestClient,
  config: GridPagination,
  field: string,
  search: OptionSearch,
  signal: AbortSignal,
): Promise<FieldOption[]> {
  const def = config.grid;
  const asked = buildOptionsQuery(def, field, search);
  if (asked.fixed) {
    return selectOptions(asked, asked.fixed);
  }
  const lookups = config.lookups ?? {};
  const lookup = Object.hasOwn(lookups, field) ? lookups[field] : null;
  const response = await runRead<GridRow[]>(
    dataApi,
    config.relation,
    printOptionsRead(def, asked, lookup),
    signal,
  );
  return (response.data ?? []).map((row) => ({
    value: String(row.value),
    label: String(row.label ?? row.value),
  }));
}

export async function dataApiTransitions(
  dataApi: PostgrestClient,
  config: GridPagination,
  signal: AbortSignal,
): Promise<[string, string][]> {
  const { transitions } = config;
  if (!transitions) {
    throw new SourceError("unsupported", { feature: "transitions" });
  }
  const response = await runRead<GridRow[]>(
    dataApi,
    transitions.relation,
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
