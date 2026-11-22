import {
  BLANK_GROUP,
  DEFAULT_LIMITS,
  getField,
  listAggregateBy,
  GROUP_LIMIT,
  listFieldFilters,
  matchesFilter,
  toGroupFilter,
  toGroupValue,
  isAggregateQuery,
  isCombineOr,
  isQueryBudgeted,
  planQuery,
  withoutFilters,
  type BaseFieldDef,
  type CountResult,
  type Filter,
  type FacetCount,
  type GridLimits,
  type GridRow,
  type GroupHeader,
  type GroupsResult,
  type NarrowedResult,
  type PageResult,
  type QueryPlan,
  type QueryState,
  type SizeResult,
  type TotalResult,
} from "@kikstart/query-grid";

import {
  assertDeclared,
  buildCappedCountSql,
  buildCappedTotalSql,
  buildExactCountSql,
  buildAggregateSql,
  buildGroupSql,
  buildPageSql,
  isTotalOrdered,
  QueryRejected,
  sumColumn,
  toPageResult,
  type SqlQuery,
} from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

const TIMEOUT = "statement_timeout";

export function listSearchSettings(
  limits: GridLimits = DEFAULT_LIMITS,
): string[] {
  return ["enable_seqscan = off", `${TIMEOUT} = ${limits.searchBudgetMs}`];
}
export const TOTAL_SETTINGS = ["enable_sort = off"];
export const NARROW_SETTINGS = ["enable_seqscan = off"];
export const QUERY_CANCELED = "57014";

const EXACT_COUNT_SETTINGS = [`${TIMEOUT} = '60s'`];
const WALK_PAGE_SIZE = 1000;

export type SqlExecutor = <T extends object>(
  sql: SqlQuery,
  settings?: string[],
  signal?: AbortSignal,
) => Promise<T[]>;

function resolveCap(query: QueryState, limits: GridLimits): number {
  return query.search !== null ? limits.searchLimit : limits.countCap;
}

// A budgeted query runs under the search's time budget, in place of any other timeout, and is refused past it.
async function runFiltered<T extends object>(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  sql: SqlQuery,
  limits: GridLimits,
  settings: string[] = [],
  signal?: AbortSignal,
): Promise<T[]> {
  if (!isQueryBudgeted(def, query)) {
    return execute<T>(sql, settings.length ? settings : undefined, signal);
  }
  const kept = settings.filter((setting) => !setting.startsWith(TIMEOUT));
  const budgeted = [...new Set([...kept, ...listSearchSettings(limits)])];
  try {
    return await execute<T>(sql, budgeted, signal);
  } catch (error) {
    const canceled = (error as { code?: string }).code === QUERY_CANCELED;
    if (canceled && !signal?.aborted) {
      throw new QueryRejected("too_broad");
    }
    throw error;
  }
}

function readSums(
  def: PostgresGridDef,
  row: Record<string, string | number | null>,
): Record<string, number> {
  return Object.fromEntries(
    (def.totalFields ?? []).map((field) => [
      field,
      Number(row[sumColumn(field)]),
    ]),
  );
}

function assertUnderLimit(size: SizeResult, limit: number): void {
  if (size.over) {
    throw new QueryRejected("narrow_first", "narrow_first", {
      rows: size.rows,
      limit,
    });
  }
}

function isAggregated(def: PostgresGridDef, query: QueryState): boolean {
  return isAggregateQuery(listAggregateBy(def), query);
}

async function sizeOf(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  limit: number,
  signal?: AbortSignal,
): Promise<SizeResult> {
  if (isAggregated(def, query)) {
    const { count } = await getAggregateTotal(def, execute, query, signal);
    return { rows: count, over: count > limit, capped: false };
  }
  const [row] = await execute<{ count: number }>(
    buildCappedCountSql(def, query, limit),
    undefined,
    signal,
  );
  const over = row.count > limit;
  return { rows: Math.min(row.count, limit), over, capped: over };
}

function wholeTable(def: PostgresGridDef, query: QueryState): QueryState {
  return {
    ...withoutFilters(query),
    search: null,
    sort: def.defaultSort,
  };
}

// A size is of the rows the ordered indexes leave, so it is planned with no text or array index and never counted through one.
function planOrdered(
  def: PostgresGridDef,
  query: QueryState,
): QueryPlan | null {
  return planQuery(def, query, true);
}

async function sizeOfOr(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  plan: QueryPlan,
  limit: number,
  signal?: AbortSignal,
): Promise<SizeResult> {
  if (!plan.terms) {
    return sizeOf(def, execute, wholeTable(def, query), limit, signal);
  }
  const sizes = await Promise.all(
    plan.terms.map((term) => sizeOf(def, execute, term, limit, signal)),
  );
  const rows = sizes.reduce((sum, size) => sum + size.rows, 0);
  return {
    rows,
    over: rows > limit || sizes.some((size) => size.over),
    capped: sizes.some((size) => size.capped),
  };
}

function sizeOfPlan(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  plan: QueryPlan,
  limit: number,
  signal?: AbortSignal,
): Promise<SizeResult> {
  return isCombineOr(query)
    ? sizeOfOr(def, execute, query, plan, limit, signal)
    : sizeOf(def, execute, plan.core, limit, signal);
}

export async function getNarrowedSizes(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
  limits: GridLimits = DEFAULT_LIMITS,
): Promise<NarrowedResult> {
  assertDeclared(def, query);
  const limit = limits.narrowLimit;
  const filters: QueryState = {
    ...query,
    search: null,
    group: [],
    cursor: null,
  };
  const andPlan = planOrdered(def, { ...filters, combine: "and" });
  const orPlan =
    filters.filters.length > 1
      ? planOrdered(def, { ...filters, combine: "or" })
      : null;
  const [andSize, orSize] = await Promise.all([
    sizeOf(
      def,
      execute,
      andPlan?.core ?? wholeTable(def, filters),
      limit,
      signal,
    ),
    orPlan
      ? sizeOfOr(
          def,
          execute,
          { ...filters, combine: "or" },
          orPlan,
          limit,
          signal,
        )
      : null,
  ]);
  return { limit, and: andSize, or: orSize };
}

async function listNarrowSettings(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  limits: GridLimits,
  signal?: AbortSignal,
): Promise<string[]> {
  assertDeclared(def, query);
  const plan = planQuery(def, query);
  if (!plan?.narrowed) {
    return [];
  }
  const limit = limits.narrowLimit;
  assertUnderLimit(
    await sizeOfPlan(def, execute, query, plan, limit, signal),
    limit,
  );
  return NARROW_SETTINGS;
}

function listAggregateGroupValues(
  field: BaseFieldDef,
  selected: Filter[],
): string[] {
  const options = (field.options ?? []).map((option) => option.value);
  const values = field.nullable ? [...options, BLANK_GROUP] : options;
  return values.filter((value) =>
    selected.every((filter) =>
      matchesFilter(field, filter, value === BLANK_GROUP ? null : value),
    ),
  );
}

async function listAggregateGroups(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  key: string,
  limits: GridLimits,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  if (isAggregated(def, query)) {
    const counts = await readAggregate(
      def,
      execute,
      query.filters,
      key,
      signal,
    );
    return {
      groups: counts
        .filter((facet) => facet.count > 0)
        .map((facet) => ({
          value: facet.value,
          label: null,
          count: facet.count,
          capped: false,
          sums: facet.sums ?? null,
        })),
      source: "aggregate",
      truncated: false,
    };
  }
  const narrow = await listNarrowSettings(def, execute, query, limits, signal);
  const own = listFieldFilters(query, key);
  const others = query.filters.filter((filter) => filter.field !== key);
  const field = getField(def, key);
  if (!field) {
    return { groups: [], source: "live", truncated: false };
  }
  const values = listAggregateGroupValues(field, own);
  const cap = limits.countCap;
  const groups = await Promise.all(
    values.map(async (value): Promise<GroupHeader> => {
      const valued = {
        ...query,
        filters: [...others, toGroupFilter(field, value)],
      };
      const [row] = await runFiltered<{ count: number }>(
        def,
        execute,
        valued,
        buildCappedCountSql(def, valued, cap),
        limits,
        narrow,
        signal,
      );
      return {
        value,
        label: null,
        count: Math.min(row.count, cap),
        capped: row.count > cap,
        sums: null,
      };
    }),
  );
  return {
    groups: groups.filter((group) => group.count > 0),
    source: "capped",
    truncated: false,
  };
}

function toAggregateHeader(
  value: string,
  count: number,
  sums: Record<string, number>,
): GroupHeader {
  return { value, label: null, count, capped: false, sums };
}

// Both levels come from one read of the aggregate table, which holds a row for every pair of values, so each header is exact at any table size.
async function listNestedGroups(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  const sql = buildAggregateSql(def, query.filters, query.group);
  const rows = sql ? await execute<AggregateRow>(sql, undefined, signal) : [];
  const parents = new Map<string, GroupHeader>();
  for (const row of rows) {
    if (row.count <= 0) {
      continue;
    }
    const value = row.value ?? "";
    const sums = readSums(def, row);
    const parent = parents.get(value) ?? {
      ...toAggregateHeader(value, 0, emptySums(def)),
      children: [],
    };
    parent.count += row.count;
    for (const key of Object.keys(sums)) {
      (parent.sums ?? {})[key] += sums[key];
    }
    parent.children?.push(
      toAggregateHeader(row.subvalue ?? "", row.count, sums),
    );
    parents.set(value, parent);
  }
  return {
    groups: [...parents.values()],
    source: "aggregate",
    truncated: false,
  };
}

function emptySums(def: PostgresGridDef): Record<string, number> {
  return Object.fromEntries((def.totalFields ?? []).map((key) => [key, 0]));
}

interface GroupRow extends Record<string, string | number | null> {
  value: string | null;
  count: number;
}

export async function listGridGroups(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
  limits: GridLimits = DEFAULT_LIMITS,
): Promise<GroupsResult> {
  assertDeclared(def, query);
  const [key] = query.group;
  if (key === undefined) {
    throw new QueryRejected("invalid_value", "invalid_value", {
      field: "group",
    });
  }
  const filters: QueryState = { ...query, group: [], cursor: null };
  if (query.group.length > 1) {
    return listNestedGroups(
      def,
      execute,
      { ...filters, group: query.group },
      signal,
    );
  }
  if (listAggregateBy(def).includes(key)) {
    return listAggregateGroups(def, execute, filters, key, limits, signal);
  }
  const plan = planOrdered(def, filters);
  const limit = limits.narrowLimit;
  assertUnderLimit(
    plan
      ? await sizeOfPlan(def, execute, filters, plan, limit, signal)
      : { rows: limit, over: true, capped: true },
    limit,
  );
  const rows = await execute<GroupRow>(
    buildGroupSql(def, query),
    NARROW_SETTINGS,
    signal,
  );
  const field = getField(def, key);
  return {
    groups: rows.slice(0, GROUP_LIMIT).flatMap((row) => {
      const value = toGroupValue(field, row.value);
      return value === null ? [] : [toGroupHeader(def, row, value)];
    }),
    source: "live",
    truncated: rows.length > GROUP_LIMIT,
  };
}

function toGroupHeader(
  def: PostgresGridDef,
  row: GroupRow,
  value: string,
): GroupHeader {
  return {
    value,
    label:
      row.label === undefined || row.label === null ? null : String(row.label),
    count: row.count,
    capped: false,
    sums: readSums(def, row),
  };
}

export async function listGridPage(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  limit: number,
  signal?: AbortSignal,
  limits: GridLimits = DEFAULT_LIMITS,
): Promise<PageResult> {
  const narrow = await listNarrowSettings(def, execute, query, limits, signal);
  const rows = await runFiltered<GridRow>(
    def,
    execute,
    query,
    buildPageSql(def, query, limit, limits),
    limits,
    narrow,
    signal,
  );
  return toPageResult(def, query, rows, limit, limits);
}

// The narrowed set is sized once, before the first page, because a probe before every page of one walk would cost more than the pages.
export async function* walkGridPages(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  pageSize: number = WALK_PAGE_SIZE,
  signal?: AbortSignal,
  limits: GridLimits = DEFAULT_LIMITS,
  maxRows: number = Number.POSITIVE_INFINITY,
): AsyncGenerator<GridRow[]> {
  const narrow = await listNarrowSettings(def, execute, query, limits, signal);
  let cursor: string | null = query.cursor;
  let sent = 0;
  do {
    signal?.throwIfAborted();
    const paged = { ...query, cursor };
    const rows = await runFiltered<GridRow>(
      def,
      execute,
      paged,
      buildPageSql(def, paged, pageSize, limits),
      limits,
      narrow,
      signal,
    );
    const page = toPageResult(def, paged, rows, pageSize, limits);
    sent += page.rows.length;
    yield page.rows;
    cursor = page.nextCursor;
  } while (cursor !== null && sent < maxRows);
}

function resolveExportCap(query: QueryState, limits: GridLimits): number {
  return query.search !== null ? limits.searchLimit : limits.exportLimit;
}

// The result is counted up to the export limit before the first page is read, so an export too large to send is refused before a byte of it is.
export async function* walkExportPages(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
  limits: GridLimits = DEFAULT_LIMITS,
): AsyncGenerator<GridRow[]> {
  const whole: QueryState = { ...query, group: [], cursor: null };
  const limit = resolveExportCap(whole, limits);
  const size = await getGridCount(def, execute, whole, false, signal, {
    ...limits,
    countCap: limit,
  });
  if (size.capped || size.count > limit) {
    throw new QueryRejected("export_too_large", "export_too_large", { limit });
  }
  yield* walkGridPages(
    def,
    execute,
    whole,
    WALK_PAGE_SIZE,
    signal,
    limits,
    limit,
  );
}

type AggregateRow = Record<string, string | number> & {
  value?: string;
  subvalue?: string;
  count: number;
};

async function readAggregate(
  def: PostgresGridDef,
  execute: SqlExecutor,
  filters: Filter[],
  by: string | null,
  signal?: AbortSignal,
): Promise<FacetCount[]> {
  const sql = buildAggregateSql(def, filters, by === null ? [] : [by]);
  if (!sql) {
    return [];
  }
  const rows = await execute<AggregateRow>(sql, undefined, signal);
  return rows.map((row) => ({
    field: by ?? "",
    value: row.value ?? "",
    count: row.count,
    sums: readSums(def, row),
  }));
}

interface AggregateTotal {
  count: number;
  sums: Record<string, number>;
}

async function getAggregateTotal(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<AggregateTotal> {
  const [whole] = await readAggregate(
    def,
    execute,
    query.filters,
    null,
    signal,
  );
  return { count: whole?.count ?? 0, sums: whole?.sums ?? {} };
}

// Each field is counted under the other filters and never its own, and only when the aggregate answers them all.
export async function listFacetCounts(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<FacetCount[]> {
  const aggregateBy = listAggregateBy(def);
  if (!isAggregated(def, query)) {
    return [];
  }
  const perField = await Promise.all(
    aggregateBy.map((key) =>
      readAggregate(
        def,
        execute,
        query.filters.filter((filter) => filter.field !== key),
        key,
        signal,
      ),
    ),
  );
  return perField.flat();
}

export async function getGridCount(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  exact: boolean,
  signal?: AbortSignal,
  limits: GridLimits = DEFAULT_LIMITS,
): Promise<CountResult> {
  assertDeclared(def, query);
  if (isAggregated(def, query)) {
    const { count } = await getAggregateTotal(def, execute, query, signal);
    return {
      count,
      capped: false,
      source: "aggregate",
    };
  }
  const narrow = await listNarrowSettings(def, execute, query, limits, signal);
  if (exact) {
    const [row] = await runFiltered<{ count: number }>(
      def,
      execute,
      query,
      buildExactCountSql(def, query),
      limits,
      [...EXACT_COUNT_SETTINGS, ...narrow],
      signal,
    );
    return { count: row.count, capped: false, source: "exact" };
  }
  const cap = resolveCap(query, limits);
  const [row] = await runFiltered<{ count: number }>(
    def,
    execute,
    query,
    buildCappedCountSql(def, query, cap),
    limits,
    narrow,
    signal,
  );
  return {
    count: Math.min(row.count, cap),
    capped: row.count > cap,
    source: "capped",
  };
}

export async function listGridTotals(
  def: PostgresGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
  limits: GridLimits = DEFAULT_LIMITS,
): Promise<TotalResult[]> {
  assertDeclared(def, query);
  const totals = def.totalFields ?? [];
  if (totals.length === 0) {
    return [];
  }
  if (isAggregated(def, query)) {
    const whole = await getAggregateTotal(def, execute, query, signal);
    return totals.map((field) => ({
      field,
      available: true,
      sum: whole.sums[field] ?? 0,
      rows: whole.count,
      source: "aggregate",
    }));
  }
  const cap = resolveCap(query, limits);
  const narrow = await listNarrowSettings(def, execute, query, limits, signal);
  const [row] = await runFiltered<Record<string, number>>(
    def,
    execute,
    query,
    buildCappedTotalSql(def, query, cap),
    limits,
    [...(isTotalOrdered(def, query) ? TOTAL_SETTINGS : []), ...narrow],
    signal,
  );
  if (row.count > cap) {
    return totals.map((field) => ({
      field,
      available: false,
      code: "over_cap",
      params: { cap },
    }));
  }
  return totals.map((field) => ({
    field,
    available: true,
    sum: row[sumColumn(field)],
    rows: row.count,
    source: "live",
  }));
}
