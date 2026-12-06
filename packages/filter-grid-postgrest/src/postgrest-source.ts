import {
  addDecimal,
  buildCountQuery,
  buildExportQuery,
  buildFacetsQuery,
  buildGroupsQuery,
  buildOptionsQuery,
  buildRowsQuery,
  buildTotalsQuery,
  compareBuckets,
  encodeCsv,
  getField,
  listFacetFields,
  resolveKeyField,
  selectOptions,
  SourceError,
  toBucketValue,
  toCountResult,
  toDecimal,
  toDecimalNumber,
  toGroupValue,
  toPageResult,
  toProblem,
  validateExportSize,
  ZERO,
  type BaseFieldDef,
  type BaseGridDef,
  type CellEdit,
  type CountResult,
  type Decimal,
  type FacetCount,
  type FieldOption,
  type GridFunctions,
  type GridRow,
  type GroupHeader,
  type GroupsResult,
  type OptionSearch,
  type PageResult,
  type QueryState,
  type RowMove,
  type SaveEditsResult,
  type TotalResult,
  validateSearchFields,
} from "@kikstart/filter-grid";

import {
  column,
  printBlankGroupRead,
  printCountRead,
  printFacetRead,
  printGroupRead,
  printOptionsRead,
  printRowsRead,
  printTotalsRead,
  selectColumns,
  sumAlias,
  type PostgrestLookup,
  type PostgrestRead,
} from "./postgrest.ts";

export interface PostgrestError {
  message: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

export interface PostgrestResponse<T> {
  data: T | null;
  error: PostgrestError | null;
  count?: number | null;
}

export type PostgrestCount = "exact" | "planned" | "estimated";

export interface PostgrestFilterBuilder<T> extends PromiseLike<
  PostgrestResponse<T>
> {
  or(filters: string): PostgrestFilterBuilder<T>;
  filter(
    column: string,
    operator: string,
    value: unknown,
  ): PostgrestFilterBuilder<T>;
  order(
    column: string,
    options?: { ascending?: boolean; nullsFirst?: boolean },
  ): PostgrestFilterBuilder<T>;
  limit(count: number): PostgrestFilterBuilder<T>;
  abortSignal(signal: AbortSignal): PostgrestFilterBuilder<T>;
  select(columns?: string): PostgrestFilterBuilder<T>;
}

export interface PostgrestQueryBuilder {
  select(
    columns?: string,
    options?: { count?: PostgrestCount; head?: boolean },
  ): PostgrestFilterBuilder<GridRow[]>;
  update(values: Record<string, unknown>): PostgrestFilterBuilder<GridRow[]>;
}

export interface PostgrestClient {
  from(relation: string): PostgrestQueryBuilder;
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<PostgrestResponse<unknown>>;
}

export interface PostgrestTransitions {
  relation: string;
  from: string;
  to: string;
}

export interface PostgrestSourceOptions {
  relation: string;
  statementTimeoutMs?: number;
  exportCeiling?: number;
  changeLane?: "update" | { rpc: string };
  reorderRow?: { rpc: string };
  saveEdits?: { rpc: string };
  transitions?: PostgrestTransitions;
  lookups?: Record<string, PostgrestLookup>;
}

const EXPORT_PAGE_SIZE = 1000;
const QUERY_CANCELED = "57014";
const RAISED = "P0001";
const CODE = /^[a-z][a-z0-9_]*$/;

function parseDetails(details: string | null | undefined): unknown {
  try {
    return JSON.parse(details ?? "{}");
  } catch {
    return {};
  }
}

// A function that refuses raises its code as the message and its params as JSON in the detail.
function toSourceError(error: PostgrestError, timeoutMs: number): SourceError {
  if (error.code === QUERY_CANCELED) {
    return new SourceError("query_timeout", { ms: timeoutMs });
  }
  if (error.code === RAISED && CODE.test(error.message)) {
    const problem = toProblem({
      code: error.message,
      params: parseDetails(error.details),
    });
    return new SourceError(problem.code, problem.params);
  }
  return new SourceError("request_failed");
}

interface Reader {
  read: <T>(
    read: PostgrestRead,
    signal: AbortSignal,
    count?: PostgrestCount,
  ) => Promise<PostgrestResponse<T>>;
  answer: <T>(response: PostgrestResponse<T>) => T;
}

function createReader(
  client: PostgrestClient,
  relation: string,
  timeoutMs: number,
): Reader {
  const answer = <T>(response: PostgrestResponse<T>): T => {
    if (response.error) {
      throw toSourceError(response.error, timeoutMs);
    }
    return response.data as T;
  };
  const read = async <T>(
    request: PostgrestRead,
    signal: AbortSignal,
    count?: PostgrestCount,
  ): Promise<PostgrestResponse<T>> => {
    let builder = client
      .from(column(request.relation ?? relation))
      .select(request.select, count ? { count, head: true } : undefined)
      .abortSignal(signal);
    if (request.where !== null) {
      builder = builder.or(request.where);
    }
    for (const order of request.order) {
      builder = builder.order(order.column, {
        ascending: order.ascending,
        nullsFirst: order.nullsFirst,
      });
    }
    if (request.limit !== null) {
      builder = builder.limit(request.limit);
    }
    const response = (await builder) as PostgrestResponse<T>;
    answer(response);
    return response;
  };
  return { read, answer };
}

type AggregateRow = Record<string, string | number | boolean | null>;

type Sums = Record<string, Decimal>;

function readSums(sums: string[], row: AggregateRow): Sums {
  return Object.fromEntries(
    sums.map((field) => [field, toDecimal(row[sumAlias(field)]) ?? ZERO]),
  );
}

function addSums(a: Sums, b: Sums): Sums {
  return Object.fromEntries(
    Object.entries(a).map(([field, sum]) => [
      field,
      addDecimal(sum, b[field] ?? ZERO),
    ]),
  );
}

function toSumNumbers(sums: Sums): Record<string, number> {
  return Object.fromEntries(
    Object.entries(sums).map(([field, sum]) => [field, toDecimalNumber(sum)]),
  );
}

function readLabel(value: unknown): string | null {
  return value === undefined || value === null ? null : String(value);
}

interface Bucket {
  value: string;
  raw: AggregateRow["value"];
  label: string | null;
  count: number;
  sums: Sums;
}

function toBucket(
  key: Parameters<typeof toBucketValue>[0],
  sums: string[],
  row: AggregateRow,
): Bucket {
  return {
    value: toBucketValue(key, row.value),
    raw: row.value ?? null,
    label: readLabel(row.label),
    count: Number(row.count),
    sums: readSums(sums, row),
  };
}

function toHeader(field: BaseFieldDef | null, bucket: Bucket): GroupHeader[] {
  const value = toGroupValue(field, bucket.raw);
  if (value === null) {
    return [];
  }
  return [
    {
      value,
      label: bucket.label,
      count: bucket.count,
      capped: false,
      sums: toSumNumbers(bucket.sums),
    },
  ];
}

export function createPostgrestSource(
  def: BaseGridDef,
  client: PostgrestClient,
  options: PostgrestSourceOptions,
): GridFunctions {
  const unsearchable = validateSearchFields(def);
  if (unsearchable) {
    throw new SourceError(unsearchable.code, unsearchable.params);
  }
  const timeoutMs = options.statementTimeoutMs ?? 0;
  const { read, answer } = createReader(client, options.relation, timeoutMs);
  const call = async <T>(fn: string, args: Record<string, unknown>) =>
    answer((await client.rpc(fn, args)) as PostgrestResponse<T>);

  const rows = async (
    query: QueryState,
    limit: number,
    signal: AbortSignal,
  ): Promise<PageResult> => {
    const asked = buildRowsQuery(def, query, limit);
    const response = await read<GridRow[]>(printRowsRead(def, asked), signal);
    return toPageResult(def, query, asked, response.data ?? []);
  };

  // An estimated count is exact up to the Data API's maximum rows and planned above it, so clamped to the cap it reads the same as every other source.
  const count = async (
    query: QueryState,
    exact: boolean,
    signal: AbortSignal,
  ): Promise<CountResult> => {
    const counted = buildCountQuery(def, query, exact);
    const response = await read(
      printCountRead(def, counted),
      signal,
      counted.cap === null ? "exact" : "estimated",
    );
    return toCountResult(response.count ?? 0, counted.cap);
  };

  const totals = async (
    query: QueryState,
    signal: AbortSignal,
  ): Promise<TotalResult[]> => {
    const totalled = buildTotalsQuery(def, query);
    const response = await read<AggregateRow[]>(
      printTotalsRead(def, totalled),
      signal,
    );
    const [row = { count: 0 }] = response.data ?? [];
    const sums = toSumNumbers(readSums(totalled.sums, row));
    return totalled.sums.map((field) => ({
      field,
      available: true,
      sum: sums[field],
      rows: Number(row.count),
    }));
  };

  const facets = async (
    query: QueryState,
    signal: AbortSignal,
  ): Promise<FacetCount[]> => {
    const perField = await Promise.all(
      listFacetFields(def).map(async ({ key }) => {
        const faceted = buildFacetsQuery(def, query, key);
        const response = await read<AggregateRow[]>(
          printFacetRead(def, faceted),
          signal,
        );
        const merged = new Map<string, Bucket>();
        for (const row of response.data ?? []) {
          const bucket = toBucket(faceted.field, faceted.sums, row);
          const known = merged.get(bucket.value);
          merged.set(
            bucket.value,
            known
              ? {
                  ...known,
                  count: known.count + bucket.count,
                  sums: addSums(known.sums, bucket.sums),
                }
              : bucket,
          );
        }
        return [...merged.values()].sort(compareBuckets(faceted.order)).map(
          (bucket): FacetCount => ({
            field: key,
            value: bucket.value,
            count: bucket.count,
            sums: toSumNumbers(bucket.sums),
          }),
        );
      }),
    );
    return perField.flat();
  };

  const groups = async (
    query: QueryState,
    signal: AbortSignal,
  ): Promise<GroupsResult> => {
    const grouped = buildGroupsQuery(def, query);
    const field = getField(def, grouped.by.field);
    const [present, blank] = await Promise.all([
      read<AggregateRow[]>(printGroupRead(def, grouped), signal),
      grouped.by.emptyIsBlank || field?.nullable
        ? read<AggregateRow[]>(printBlankGroupRead(def, grouped), signal)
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
    const ranked = buckets.sort(compareBuckets(grouped.order));
    return {
      groups: ranked
        .slice(0, grouped.limit)
        .flatMap((bucket) => toHeader(field, bucket)),
      truncated: ranked.length > grouped.limit,
    };
  };

  // Pages are read up to one row past the ceiling, since a count capped at 10,000 could never prove an export larger than 50,000.
  const exportCsv = async (
    query: QueryState,
    columns: string[] | null,
    signal: AbortSignal,
  ): Promise<string> => {
    const whole: QueryState = { ...query, group: [], cursor: null };
    const exported = buildExportQuery(
      def,
      whole,
      columns,
      options.exportCeiling,
    );
    const all: GridRow[] = [];
    let cursor: string | null = null;
    do {
      const page = await rows(
        { ...whole, cursor },
        Math.min(EXPORT_PAGE_SIZE, exported.ceiling + 1 - all.length),
        signal,
      );
      all.push(...page.rows);
      const refused = validateExportSize(exported, all.length);
      if (refused) {
        throw refused;
      }
      cursor = page.nextCursor;
    } while (cursor !== null);
    return encodeCsv(
      exported.columns.map((key) => getField(def, key) as BaseFieldDef),
      all,
    );
  };

  const lane = options.changeLane;
  const laneField = def.laneField;
  const changeLane = async (id: string, to: string): Promise<GridRow> => {
    if (typeof lane === "object") {
      const moved = await call<GridRow | GridRow[]>(lane.rpc, { id, to });
      const row = Array.isArray(moved) ? moved[0] : moved;
      if (!row) {
        throw new SourceError("unknown_row", { id });
      }
      return row;
    }
    const response = await client
      .from(column(options.relation))
      .update({ [column(laneField ?? "")]: to })
      .filter(column(resolveKeyField(def)), "eq", id)
      .select(selectColumns(def));
    const [row] = answer(response) ?? [];
    if (!row) {
      throw new SourceError("unknown_row", { id });
    }
    return row;
  };

  const { reorderRow, saveEdits, transitions } = options;
  const listTransitions = async (
    spec: PostgrestTransitions,
    signal: AbortSignal,
  ): Promise<[string, string][]> => {
    const response = await read<GridRow[]>(
      {
        relation: spec.relation,
        select: `${column(spec.from)},${column(spec.to)}`,
        where: null,
        order: [],
        limit: null,
      },
      signal,
    );
    return (response.data ?? []).map((row) => [
      String(row[spec.from]),
      String(row[spec.to]),
    ]);
  };

  const lookups = options.lookups ?? {};
  const listOptions = async (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ): Promise<FieldOption[]> => {
    const asked = buildOptionsQuery(def, field, search);
    if (asked.fixed) {
      return selectOptions(asked, asked.fixed);
    }
    const lookup = Object.hasOwn(lookups, field) ? lookups[field] : null;
    const response = await read<GridRow[]>(
      printOptionsRead(def, asked, lookup),
      signal,
    );
    return (response.data ?? []).map((row) => ({
      value: String(row.value),
      label: String(row.label ?? row.value),
    }));
  };

  return {
    rows: ({ limit, ...query }, signal) => rows(query, limit, signal),
    options: listOptions,
    count: ({ exact, ...query }, signal) => count(query, exact, signal),
    ...((def.totalFields ?? []).length > 0 ? { totals } : {}),
    ...(listFacetFields(def).length > 0 ? { facets } : {}),
    groups,
    export: ({ columns, ...query }, signal) =>
      exportCsv(query, columns, signal),
    ...(lane !== undefined && laneField !== undefined ? { changeLane } : {}),
    ...(reorderRow
      ? {
          reorderRow: (move: RowMove) =>
            call<GridRow[]>(reorderRow.rpc, {
              id: move.id,
              after: move.after,
              before: move.before,
              lane: move.lane ?? null,
            }),
        }
      : {}),
    ...(saveEdits
      ? {
          saveEdits: (edits: CellEdit[]) =>
            call<SaveEditsResult>(saveEdits.rpc, { edits }),
        }
      : {}),
    ...(transitions
      ? {
          transitions: (signal: AbortSignal) =>
            listTransitions(transitions, signal),
        }
      : {}),
  };
}
