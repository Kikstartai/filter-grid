import { SourceError, toProblem, type GridRow } from "@kikstart/filter-grid";
import { toDatabaseProblem } from "@/lib/grid-query";

import { column, type PostgrestRead } from "./postgrest";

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
export function dataApiError(error: PostgrestError): SourceError {
  const problem = toDatabaseProblem(error, false);
  if (problem) {
    return problem;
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

type Clauses = Pick<PostgrestRead, "where" | "order" | "limit">;

export function applyClauses<T>(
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

// One read: the relation, its select, then its where, order and limit, and the same for an embedded relation.
export async function runRead<T>(
  dataApi: PostgrestClient,
  relation: string,
  read: PostgrestRead,
  signal: AbortSignal,
  count?: PostgrestCount,
): Promise<PostgrestResponse<T>> {
  let q = dataApi
    .from(column(read.relation ?? relation))
    .select(read.select, count ? { count, head: true } : undefined)
    .abortSignal(signal);
  q = applyClauses(q, read);
  if (read.embed) {
    q = applyClauses(q, read.embed, read.embed.name);
  }
  const response = (await q) as PostgrestResponse<T>;
  if (response.error) {
    throw dataApiError(response.error);
  }
  return response;
}

export async function callFunction<T>(
  dataApi: PostgrestClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  const response = (await dataApi.rpc(fn, args)) as PostgrestResponse<T>;
  if (response.error) {
    throw dataApiError(response.error);
  }
  return response.data as T;
}
