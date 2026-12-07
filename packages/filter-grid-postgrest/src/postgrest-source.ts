import {
  addDecimal,
  buildCountQuery,
  buildExportQuery,
  buildFacetsQuery,
  buildGroupsQuery,
  buildLaneCountsQuery,
  buildLaneRowsQuery,
  buildOptionsQuery,
  buildRowsQuery,
  buildTotalsQuery,
  DEFAULT_EDIT_LIMIT,
  compareBuckets,
  encodeCsv,
  getField,
  listFacetFields,
  listFacetQueryFields,
  normalizeCellEdits,
  normalizeMoveWrites,
  selectOptions,
  SourceError,
  listBucketValues,
  toBucketValue,
  toCountResult,
  toDecimal,
  toGroupsResult,
  toSumNumbers,
  toLaneCounts,
  toLanePages,
  toPageResult,
  toProblem,
  toTimeoutProblem,
  toTotalResults,
  validateExportCount,
  ZERO,
  type BaseGridDef,
  type CellEdit,
  type CountResult,
  type DecimalSums,
  type FacetCount,
  type FacetsInput,
  type FieldOption,
  type GridFunctions,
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
  type MoveWrite,
  type SaveEditsResult,
  type TotalResult,
  validateGridDef,
} from "@kikstart/filter-grid";

import {
  column,
  printBlankGroupRead,
  printCountRead,
  printExportRead,
  printFacetRead,
  printGroupRead,
  printLaneCountsRead,
  printLaneRowsRead,
  printOptionsRead,
  printRowsRead,
  printTotalsRead,
  sumAlias,
  type PostgrestLanes,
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

export interface PostgrestReferenced {
  referencedTable?: string;
}

export interface PostgrestFilterBuilder<T> extends PromiseLike<
  PostgrestResponse<T>
> {
  or(filters: string, options?: PostgrestReferenced): PostgrestFilterBuilder<T>;
  filter(
    column: string,
    operator: string,
    value: unknown,
  ): PostgrestFilterBuilder<T>;
  order(
    column: string,
    options?: PostgrestReferenced & {
      ascending?: boolean;
      nullsFirst?: boolean;
    },
  ): PostgrestFilterBuilder<T>;
  limit(
    count: number,
    options?: PostgrestReferenced,
  ): PostgrestFilterBuilder<T>;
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
  exportCeiling?: number;
  changeLane?: { rpc: string };
  reorderRow?: { rpc: string };
  saveEdits?: { rpc: string; editLimit?: number };
  transitions?: PostgrestTransitions;
  lookups?: Record<string, PostgrestLookup>;
  lanes?: PostgrestLanes;
}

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
function toSourceError(error: PostgrestError): SourceError {
  const timedOut = toTimeoutProblem(error, false);
  if (timedOut) {
    return timedOut;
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

type Clauses = Pick<PostgrestRead, "where" | "order" | "limit">;

function applyClauses<T>(
  given: PostgrestFilterBuilder<T>,
  clauses: Clauses,
  referencedTable?: string,
): PostgrestFilterBuilder<T> {
  const options =
    referencedTable === undefined ? undefined : { referencedTable };
  let builder = given;
  if (clauses.where !== null) {
    builder = builder.or(clauses.where, options);
  }
  for (const order of clauses.order) {
    builder = builder.order(order.column, {
      ascending: order.ascending,
      nullsFirst: order.nullsFirst,
      ...options,
    });
  }
  if (clauses.limit !== null) {
    builder = builder.limit(clauses.limit, options);
  }
  return builder;
}

function createReader(client: PostgrestClient, relation: string): Reader {
  const answer = <T>(response: PostgrestResponse<T>): T => {
    if (response.error) {
      throw toSourceError(response.error);
    }
    return response.data as T;
  };
  const read = async <T>(
    request: PostgrestRead,
    signal: AbortSignal,
    count?: PostgrestCount,
  ): Promise<PostgrestResponse<T>> => {
    const builder = client
      .from(column(request.relation ?? relation))
      .select(request.select, count ? { count, head: true } : undefined)
      .abortSignal(signal);
    const read = applyClauses(builder, request);
    const response = (await (request.embed
      ? applyClauses(read, request.embed, request.embed.name)
      : read)) as PostgrestResponse<T>;
    answer(response);
    return response;
  };
  return { read, answer };
}

type AggregateRow = Record<string, string | number | boolean | null | string[]>;

interface LaneRowsRow {
  lane: string;
  rows: GridRow[] | null;
}

function readSums(sums: string[], row: AggregateRow): DecimalSums {
  return Object.fromEntries(
    sums.map((field) => [field, toDecimal(row[sumAlias(field)]) ?? ZERO]),
  );
}

function addSums(a: DecimalSums, b: DecimalSums): DecimalSums {
  return Object.fromEntries(
    Object.entries(a).map(([field, sum]) => [
      field,
      addDecimal(sum, b[field] ?? ZERO),
    ]),
  );
}

function readLabel(value: unknown): string | null {
  return value === undefined || value === null ? null : String(value);
}

interface Bucket extends Omit<GroupBucket, "sums"> {
  sums: DecimalSums;
}

function toBucket(
  key: Parameters<typeof toBucketValue>[0],
  sums: string[],
  row: AggregateRow,
): Bucket {
  return {
    value: toBucketValue(key, row.value),
    raw: row.value,
    label: readLabel(row.label),
    count: Number(row.count),
    sums: readSums(sums, row),
  };
}

export function createPostgrestSource(
  def: BaseGridDef,
  client: PostgrestClient,
  options: PostgrestSourceOptions,
): GridFunctions {
  const unsearchable = validateGridDef(def);
  if (unsearchable) {
    throw new SourceError(unsearchable.code, unsearchable.params);
  }
  const { read, answer } = createReader(client, options.relation);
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

  // A planned estimate can sit under the cap when far more rows match, so the count is always exact and clamped to the cap; the statement timeout bounds it.
  const count = async (
    query: QueryState,
    exact: boolean,
    signal: AbortSignal,
  ): Promise<CountResult> => {
    const counted = buildCountQuery(def, query, exact);
    const response = await read(printCountRead(def, counted), signal, "exact");
    return toCountResult(response.count ?? 0, counted.cap);
  };

  const laneCounts = async (
    { lanes, ...query }: LaneCountsInput,
    signal: AbortSignal,
  ): Promise<LaneCount[]> => {
    const counted = buildLaneCountsQuery(def, query, lanes);
    const response = await read<AggregateRow[]>(
      printLaneCountsRead(def, counted),
      signal,
    );
    return toLaneCounts(
      counted,
      new Map(
        (response.data ?? []).map((row) => [
          String(row.lane),
          Number(row.count),
        ]),
      ),
    );
  };

  const laneRows = async (
    lanes: PostgrestLanes,
    { lanes: asked, limit, ...query }: LaneRowsInput,
    signal: AbortSignal,
  ): Promise<LanePage[]> => {
    const paged = buildLaneRowsQuery(def, query, asked, limit);
    const response = await read<LaneRowsRow[]>(
      printLaneRowsRead(def, paged, lanes, options.relation),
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
    return toTotalResults(
      totalled,
      toSumNumbers(readSums(totalled.sums, row)),
      Number(row.count),
    );
  };

  const facets = async (
    { fields, ...query }: FacetsInput,
    signal: AbortSignal,
  ): Promise<FacetCount[]> => {
    const perField = await Promise.all(
      listFacetQueryFields(def, fields).map(async (key) => {
        const faceted = buildFacetsQuery(def, query, key);
        const response = await read<AggregateRow[]>(
          printFacetRead(def, faceted),
          signal,
        );
        const merged = new Map<string, Bucket>();
        // PostgREST groups a list field by the whole list, so each list's rows are added to the bucket of every value it holds.
        for (const row of response.data ?? []) {
          const read = toBucket(faceted.field, faceted.sums, row);
          for (const value of listBucketValues(faceted.field, row.value)) {
            const bucket = { ...read, value };
            const known = merged.get(value);
            merged.set(
              value,
              known
                ? {
                    ...known,
                    count: known.count + bucket.count,
                    sums: addSums(known.sums, bucket.sums),
                  }
                : bucket,
            );
          }
        }
        const ranked = compareBuckets(faceted.order, getField(def, key));
        return [...merged.values()].sort(ranked).map(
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
    return toGroupsResult(
      grouped,
      field,
      buckets.map((bucket) => ({ ...bucket, sums: toSumNumbers(bucket.sums) })),
    );
  };

  const exportCsv = async (
    query: QueryState,
    columns: string[] | null,
    signal: AbortSignal,
  ): Promise<string> => {
    const exported = buildExportQuery(
      def,
      query,
      columns,
      options.exportCeiling,
    );
    const counted = await read(
      printCountRead(def, exported.count),
      signal,
      "exact",
    );
    const refused = validateExportCount(
      exported,
      toCountResult(counted.count ?? 0, exported.count.cap),
    );
    if (refused) {
      throw refused;
    }
    const response = await read<GridRow[]>(
      printExportRead(def, exported),
      signal,
    );
    return encodeCsv(exported.fields, response.data ?? []);
  };

  const lane = options.changeLane;
  const { lanes } = options;
  const laneField = def.laneField;
  // Core reads the list first, as every source does; the application's function, printed by the SQL package, runs every check again, since the role may call it directly.
  const move = async (spec: { rpc: string }, given: MoveWrite[]) =>
    call<GridRow[]>(spec.rpc, { writes: normalizeMoveWrites(def, given) });
  const save = async (
    spec: { rpc: string; editLimit?: number },
    given: CellEdit[],
  ): Promise<SaveEditsResult> => {
    const edits = normalizeCellEdits(def, given, {
      editLimit: spec.editLimit ?? DEFAULT_EDIT_LIMIT,
    });
    if (edits.length === 0) {
      return { saved: true, rows: [] };
    }
    return call<SaveEditsResult>(spec.rpc, { edits });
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
    ...(laneField !== undefined ? { laneCounts } : {}),
    ...(laneField !== undefined && lanes !== undefined
      ? {
          laneRows: (input: LaneRowsInput, signal: AbortSignal) =>
            laneRows(lanes, input, signal),
        }
      : {}),
    ...((def.totalFields ?? []).length > 0 ? { totals } : {}),
    ...(listFacetFields(def).length > 0 ? { facets } : {}),
    groups,
    export: ({ columns, ...query }, signal) =>
      exportCsv(query, columns, signal),
    ...(lane !== undefined && laneField !== undefined
      ? {
          changeLane: (writes: MoveWrite[]) => move(lane, writes),
        }
      : {}),
    ...(reorderRow
      ? { reorderRow: (writes: MoveWrite[]) => move(reorderRow, writes) }
      : {}),
    ...(saveEdits
      ? {
          saveEdits: (edits: CellEdit[]) => save(saveEdits, edits),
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
