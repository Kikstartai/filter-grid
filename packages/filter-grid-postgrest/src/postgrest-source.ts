import {
  encodeCsv,
  getField,
  GROUP_LIMIT,
  listExportFields,
  listFacetFields,
  SourceError,
  toGroupValue,
  type BaseGridDef,
  type CellEdit,
  type CountResult,
  type FacetCount,
  type GridFunctions,
  type GridRow,
  type GroupHeader,
  type GroupsResult,
  type PageResult,
  type ProblemParams,
  type QueryState,
  type RowMove,
  type SaveEditsResult,
  type TotalResult,
  type FieldOption,
  type OptionSearch,
} from "@kikstart/filter-grid";

import {
  buildFacetRead,
  buildGroupRead,
  buildOptionRead,
  buildPageRead,
  buildTotalRead,
  column,
  sumAlias,
  toNextCursor,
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

// The part of a PostgREST client's query builder the source calls; postgrest-js and the clients built on it match it.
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
    options?: { ascending?: boolean },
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
  pageLimit?: number;
  countCap?: number;
  exportLimit?: number;
  statementTimeoutMs?: number;
  changeLane?: "update" | { rpc: string };
  reorderRow?: { rpc: string };
  saveEdits?: { rpc: string };
  transitions?: PostgrestTransitions;
  lookups?: Record<string, PostgrestLookup>;
}

const DEFAULT_PAGE_LIMIT = 200;
const PAGE_LIMIT_MAX = 1000;
const DEFAULT_COUNT_CAP = 10_000;
const DEFAULT_EXPORT_LIMIT = 50_000;
const EXPORT_PAGE_SIZE = 1000;
const QUERY_CANCELED = "57014";
const RAISED = "P0001";
const CODE = /^[a-z][a-z0-9_]*$/;

function readParams(details: string | null | undefined): ProblemParams {
  try {
    const parsed: unknown = JSON.parse(details ?? "{}");
    return typeof parsed === "object" && parsed !== null
      ? (parsed as ProblemParams)
      : {};
  } catch {
    return {};
  }
}

// A function that refuses raises its code as the message and its params as JSON in the detail; a statement timeout is named with the grid's limit.
function toSourceError(error: PostgrestError, timeoutMs: number): SourceError {
  if (error.code === QUERY_CANCELED) {
    return new SourceError("query_timeout", { ms: timeoutMs });
  }
  if (error.code === RAISED && CODE.test(error.message)) {
    return new SourceError(error.message, readParams(error.details));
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
      .from(column(relation))
      .select(request.select, count ? { count, head: true } : undefined)
      .abortSignal(signal);
    if (request.where !== null) {
      builder = builder.or(request.where);
    }
    for (const order of request.order) {
      builder = builder.order(order.column, { ascending: order.ascending });
    }
    if (request.limit !== null) {
      builder = builder.limit(request.limit);
    }
    const response = await builder;
    if (response.error) {
      throw toSourceError(response.error, timeoutMs);
    }
    return response as PostgrestResponse<T>;
  };
  return { read, answer };
}

type AggregateRow = Record<string, string | number | boolean | null>;

function readSums(def: BaseGridDef, row: AggregateRow): Record<string, number> {
  return Object.fromEntries(
    (def.totalFields ?? []).map((field) => [
      field,
      Number(row[sumAlias(field)] ?? 0),
    ]),
  );
}

function readLabel(value: unknown): string | null {
  return value === undefined || value === null ? null : String(value);
}

function toHeader(
  def: BaseGridDef,
  row: AggregateRow,
  value: string,
  label: unknown,
): GroupHeader {
  return {
    value,
    label: readLabel(label),
    count: Number(row.count),
    capped: false,
    sums: readSums(def, row),
  };
}

function sortHeaders(headers: GroupHeader[]): GroupHeader[] {
  return [...headers].sort(
    (a, b) => b.count - a.count || a.value.localeCompare(b.value),
  );
}

function addSums(
  into: Record<string, number> | null,
  from: Record<string, number> | null,
): Record<string, number> | null {
  if (!into || !from) {
    return into ?? from;
  }
  return Object.fromEntries(
    Object.entries(into).map(([field, sum]) => [
      field,
      sum + (from[field] ?? 0),
    ]),
  );
}

// Two levels arrive as one row per pair; each parent sums its pairs, and only the largest parents and, under each, the largest children are kept.
function toGroups(
  def: BaseGridDef,
  query: QueryState,
  rows: AggregateRow[],
): GroupsResult {
  const [key, subkey] = query.group;
  const field = getField(def, key);
  if (subkey === undefined) {
    const headers = sortHeaders(
      rows.flatMap((row) => {
        const value = toGroupValue(field, row.value);
        return value === null ? [] : [toHeader(def, row, value, row.label)];
      }),
    );
    return {
      groups: headers.slice(0, GROUP_LIMIT),
      truncated: headers.length > GROUP_LIMIT,
    };
  }
  const subfield = getField(def, subkey);
  const parents = new Map<string, GroupHeader>();
  for (const row of rows) {
    const value = toGroupValue(field, row.value);
    const subvalue = toGroupValue(subfield, row.subvalue);
    if (value === null || subvalue === null) {
      continue;
    }
    const child = toHeader(def, row, subvalue, row.sublabel);
    const known = parents.get(value);
    const parent: GroupHeader = known
      ? {
          ...known,
          count: known.count + child.count,
          sums: addSums(known.sums, child.sums),
        }
      : { ...toHeader(def, row, value, row.label), children: [] };
    parent.children = [...(known?.children ?? []), child];
    parents.set(value, parent);
  }
  const sorted = sortHeaders([...parents.values()]);
  return {
    groups: sorted.slice(0, GROUP_LIMIT).map((parent) => ({
      ...parent,
      children: sortHeaders(parent.children ?? []).slice(0, GROUP_LIMIT),
    })),
    truncated: sorted.length > GROUP_LIMIT,
  };
}

function clampLimit(limit: number, pageLimit: number): number {
  if (!Number.isFinite(limit) || limit < 1) {
    return pageLimit;
  }
  return Math.min(Math.floor(limit), PAGE_LIMIT_MAX);
}

export function createPostgrestSource(
  def: BaseGridDef,
  client: PostgrestClient,
  options: PostgrestSourceOptions,
): GridFunctions {
  const pageLimit = Math.min(
    options.pageLimit ?? DEFAULT_PAGE_LIMIT,
    PAGE_LIMIT_MAX,
  );
  const countCap = options.countCap ?? DEFAULT_COUNT_CAP;
  const exportLimit = options.exportLimit ?? DEFAULT_EXPORT_LIMIT;
  const timeoutMs = options.statementTimeoutMs ?? 0;
  const { read, answer } = createReader(client, options.relation, timeoutMs);
  const call = async <T>(fn: string, args: Record<string, unknown>) =>
    answer((await client.rpc(fn, args)) as PostgrestResponse<T>);

  const rows = async (
    query: QueryState,
    limit: number,
    signal: AbortSignal,
  ): Promise<PageResult> => {
    const size = clampLimit(limit, pageLimit);
    const response = await read<GridRow[]>(
      buildPageRead(def, query, size),
      signal,
    );
    const all = response.data ?? [];
    const page = all.slice(0, size);
    const last = page[page.length - 1];
    return {
      rows: page,
      nextCursor:
        all.length > size && last ? toNextCursor(def, query, last) : null,
    };
  };

  const count = async (
    query: QueryState,
    exact: boolean,
    signal: AbortSignal,
  ): Promise<CountResult> => {
    const request = { ...buildPageRead(def, { ...query, cursor: null }, 0) };
    const response = await read(
      { ...request, order: [], limit: 0 },
      signal,
      exact ? "exact" : "estimated",
    );
    const total = response.count ?? 0;
    if (exact) {
      return { count: total, capped: false };
    }
    return { count: Math.min(total, countCap), capped: total > countCap };
  };

  const totals = async (
    query: QueryState,
    signal: AbortSignal,
  ): Promise<TotalResult[]> => {
    const response = await read<AggregateRow[]>(
      buildTotalRead(def, query),
      signal,
    );
    const [row = { count: 0 }] = response.data ?? [];
    const sums = readSums(def, row);
    return (def.totalFields ?? []).map((field) => ({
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
        const response = await read<AggregateRow[]>(
          buildFacetRead(def, query, key),
          signal,
        );
        return (response.data ?? []).flatMap((row): FacetCount[] =>
          row.value === null
            ? []
            : [
                {
                  field: key,
                  value: String(row.value),
                  count: Number(row.count),
                  sums: readSums(def, row),
                },
              ],
        );
      }),
    );
    return perField.flat();
  };

  const groups = async (
    query: QueryState,
    signal: AbortSignal,
  ): Promise<GroupsResult> => {
    const response = await read<AggregateRow[]>(
      buildGroupRead(def, query),
      signal,
    );
    return toGroups(def, query, response.data ?? []);
  };

  // The rows are counted up to the export limit first, so an export too large to send is refused before a page of it is read.
  const exportCsv = async (
    query: QueryState,
    columns: string[] | null,
    signal: AbortSignal,
  ): Promise<string> => {
    const stray = columns?.find((key) => !getField(def, key));
    if (stray !== undefined || columns?.length === 0) {
      throw new SourceError("unknown_field", { field: stray ?? "columns" });
    }
    const whole: QueryState = { ...query, group: [], cursor: null };
    const counted = await count(whole, true, signal);
    if (counted.count > exportLimit) {
      throw new SourceError("export_too_large", { limit: exportLimit });
    }
    const all: GridRow[] = [];
    let cursor: string | null = null;
    do {
      const page = await rows({ ...whole, cursor }, EXPORT_PAGE_SIZE, signal);
      all.push(...page.rows);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return encodeCsv(listExportFields(def, columns ?? undefined), all);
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
    const key = column(def.key ?? "id");
    const response = await client
      .from(column(options.relation))
      .update({ [column(laneField ?? "")]: to })
      .filter(key, "eq", id)
      .select(def.fields.map((field) => column(field.key)).join(","));
    const [row] = answer(response) ?? [];
    if (!row) {
      throw new SourceError("unknown_row", { id });
    }
    return row;
  };

  const transitions = options.transitions;
  const listTransitions = async (
    signal: AbortSignal,
  ): Promise<[string, string][]> => {
    const spec = transitions as PostgrestTransitions;
    const response = await client
      .from(column(spec.relation))
      .select(`${column(spec.from)},${column(spec.to)}`)
      .abortSignal(signal);
    return (answer(response) ?? []).map((row) => [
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
    if (!Object.hasOwn(lookups, field)) {
      throw new SourceError("no_option_lookup", { field });
    }
    const spec = buildOptionRead(lookups[field], search);
    let builder = client
      .from(spec.relation)
      .select(spec.select)
      .order(spec.order)
      .limit(spec.limit);
    if (spec.where) {
      builder = builder.or(spec.where);
    }
    const found = answer(await builder.abortSignal(signal)) ?? [];
    return found.map((row) => ({
      value: String(row.value),
      label: String(row.label),
    }));
  };

  return {
    rows: ({ limit, ...query }, signal) => rows(query, limit, signal),
    ...(Object.keys(lookups).length > 0 ? { options: listOptions } : {}),
    count: ({ exact, ...query }, signal) => count(query, exact, signal),
    ...((def.totalFields ?? []).length > 0 ? { totals } : {}),
    ...(listFacetFields(def).length > 0 ? { facets } : {}),
    groups,
    ...(exportLimit > 0
      ? {
          export: ({ columns, ...query }, signal) =>
            exportCsv(query, columns, signal),
        }
      : {}),
    ...(lane !== undefined && laneField !== undefined ? { changeLane } : {}),
    ...(options.reorderRow
      ? {
          reorderRow: (move: RowMove) =>
            call<GridRow[]>((options.reorderRow as { rpc: string }).rpc, {
              id: move.id,
              after: move.after,
              before: move.before,
              lane: move.lane ?? null,
            }),
        }
      : {}),
    ...(options.saveEdits
      ? {
          saveEdits: (edits: CellEdit[]) =>
            call<SaveEditsResult>((options.saveEdits as { rpc: string }).rpc, {
              edits,
            }),
        }
      : {}),
    ...(transitions ? { transitions: listTransitions } : {}),
  };
}
