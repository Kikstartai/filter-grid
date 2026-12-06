import {
  encodeCsv,
  getField,
  GROUP_LIMIT,
  isLaneEdit,
  isValidFieldValue,
  listEditableFields,
  listExportFields,
  listFacetFields,
  resolveKeyField,
  SourceError,
  toGroupValue,
  validateCellEdit,
  validateEditBatch,
  type CellEdit,
  type CountResult,
  type EditFailure,
  type GridFunctions,
  type SaveEditsResult,
  type FacetCount,
  type GridRow,
  type GroupHeader,
  type GroupsResult,
  type PageResult,
  type QueryState,
  type TotalResult,
  validateSearchFields,
} from "@kikstart/filter-grid";

import {
  assertValidRead,
  buildCappedCountSql,
  buildExactCountSql,
  buildFacetSql,
  buildGroupSql,
  buildPageSql,
  buildEditSql,
  buildTotalSql,
  listEditFailures,
  sumColumn,
  toPageResult,
  type EditResultRow,
  type SqlQuery,
} from "./sql.ts";
import { resolveSqlLimits, type SqlGridDef } from "./sql-def.ts";

export const QUERY_CANCELED = "57014";

const WALK_PAGE_SIZE = 1000;

export type SqlExecutor = <T extends object>(
  sql: SqlQuery,
  signal?: AbortSignal,
) => Promise<T[]>;

type SummedRow = Record<string, string | number | null>;

function readSums(
  def: SqlGridDef,
  row: SummedRow,
  prefix = "",
): Record<string, number> {
  return Object.fromEntries(
    (def.totalFields ?? []).map((field) => [
      field,
      Number(row[`${prefix}${sumColumn(field)}`]),
    ]),
  );
}

function readLabel(value: string | number | null | undefined): string | null {
  return value === undefined || value === null ? null : String(value);
}

export async function listGridPage(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  limit: number,
  signal?: AbortSignal,
): Promise<PageResult> {
  const rows = await execute<GridRow>(buildPageSql(def, query, limit), signal);
  return toPageResult(def, query, rows, limit);
}

export async function* walkGridPages(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  pageSize: number = WALK_PAGE_SIZE,
  signal?: AbortSignal,
  maxRows: number = Number.POSITIVE_INFINITY,
): AsyncGenerator<GridRow[]> {
  let cursor: string | null = query.cursor;
  let sent = 0;
  do {
    signal?.throwIfAborted();
    const page = await listGridPage(
      def,
      execute,
      { ...query, cursor },
      pageSize,
      signal,
    );
    sent += page.rows.length;
    yield page.rows;
    cursor = page.nextCursor;
  } while (cursor !== null && sent < maxRows);
}

// The result is counted up to the export limit before the first page is read, so an export too large to send is refused before a byte of it is.
export async function* walkExportPages(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): AsyncGenerator<GridRow[]> {
  const whole: QueryState = { ...query, group: [], cursor: null };
  const limit = resolveSqlLimits(def).exportLimit;
  const [row] = await execute<{ count: number }>(
    buildCappedCountSql(def, whole, limit),
    signal,
  );
  if (row.count > limit) {
    throw new SourceError("export_too_large", { limit });
  }
  yield* walkGridPages(def, execute, whole, WALK_PAGE_SIZE, signal, limit);
}

export async function getGridCount(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  exact: boolean,
  signal?: AbortSignal,
): Promise<CountResult> {
  assertValidRead(def, query);
  if (exact) {
    const [row] = await execute<{ count: number }>(
      buildExactCountSql(def, query),
      signal,
    );
    return { count: row.count, capped: false };
  }
  const cap = resolveSqlLimits(def).countCap;
  const [row] = await execute<{ count: number }>(
    buildCappedCountSql(def, query, cap),
    signal,
  );
  return {
    count: Math.min(row.count, cap),
    capped: row.count > cap,
  };
}

export async function listGridTotals(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<TotalResult[]> {
  assertValidRead(def, query);
  const totals = def.totalFields ?? [];
  if (totals.length === 0) {
    return [];
  }
  const [row] = await execute<SummedRow>(buildTotalSql(def, query), signal);
  const sums = readSums(def, row);
  return totals.map((field) => ({
    field,
    available: true,
    sum: sums[field],
    rows: Number(row.count),
  }));
}

export async function listFacetCounts(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<FacetCount[]> {
  assertValidRead(def, query);
  const perField = await Promise.all(
    listFacetFields(def).map(async ({ key }) => {
      const rows = await execute<SummedRow>(
        buildFacetSql(def, query, key),
        signal,
      );
      return rows.flatMap((row): FacetCount[] =>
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
}

interface GroupRow extends SummedRow {
  value: string | null;
  count: number;
}

function toGroupHeader(
  def: SqlGridDef,
  row: GroupRow,
  value: string,
): GroupHeader {
  return {
    value,
    label: readLabel(row.label),
    count: Number(row.count),
    capped: false,
    sums: readSums(def, row),
  };
}

function nestGroups(
  def: SqlGridDef,
  query: QueryState,
  rows: GroupRow[],
): GroupHeader[] {
  const [key, subkey] = query.group;
  const field = getField(def, key);
  const subfield = getField(def, subkey);
  const parents = new Map<string, GroupHeader>();
  for (const row of rows) {
    const value = toGroupValue(field, row.value);
    const subvalue = toGroupValue(subfield, row.subvalue);
    if (value === null || subvalue === null) {
      continue;
    }
    const parent = parents.get(value) ?? {
      ...toGroupHeader(def, row, value),
      count: Number(row.parent_count),
      sums: readSums(def, row, "parent_"),
      children: [],
    };
    parent.children?.push({
      ...toGroupHeader(def, row, subvalue),
      label: readLabel(row.sublabel),
    });
    parents.set(value, parent);
  }
  return [...parents.values()];
}

export async function listGridGroups(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  const rows = await execute<GroupRow>(buildGroupSql(def, query), signal);
  if (query.group.length > 1) {
    const kept = rows.filter((row) => Number(row.parent_rank) <= GROUP_LIMIT);
    return {
      groups: nestGroups(def, query, kept),
      truncated: kept.length < rows.length,
    };
  }
  const field = getField(def, query.group[0]);
  return {
    groups: rows.slice(0, GROUP_LIMIT).flatMap((row) => {
      const value = toGroupValue(field, row.value);
      return value === null ? [] : [toGroupHeader(def, row, value)];
    }),
    truncated: rows.length > GROUP_LIMIT,
  };
}

export interface SqlEditOptions {
  fields: string[];
  transitions?: (signal: AbortSignal) => Promise<[string, string][]>;
  authorize?: (edits: CellEdit[]) => EditFailure[] | Promise<EditFailure[]>;
}

export interface SqlSourceOptions {
  edit?: SqlEditOptions;
}

function isCanceled(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === QUERY_CANCELED;
}

// Postgres cancels with one code whether the request was dropped or the timeout fired; only a dropped request has an aborted signal.
function withTimeoutProblem(execute: SqlExecutor, ms: number): SqlExecutor {
  return async <T extends object>(sql: SqlQuery, signal?: AbortSignal) => {
    try {
      return await execute<T>(sql, signal);
    } catch (error) {
      if (isCanceled(error) && !signal?.aborted) {
        throw new SourceError("query_timeout", { ms });
      }
      throw error;
    }
  };
}

// A key is kept in the form Postgres prints it, so two spellings of one row are one row and an answer matches its edit exactly.
function normalizeRowId(def: SqlGridDef, value: string): string {
  const type = getField(def, resolveKeyField(def))?.type;
  if (type === "id") {
    return value.toLowerCase();
  }
  return type === "integer" ? BigInt(value).toString() : value;
}

// A lane edit is one UPDATE and never goes through the application's lane change, so the lane field edits only when the application also passes transitions and authorize, where its own lane rules run.
function listEditable(def: SqlGridDef, edit: SqlEditOptions): Set<string> {
  const lane = edit.transitions !== undefined && edit.authorize !== undefined;
  return new Set(
    listEditableFields(def, edit.fields).filter(
      (key) => lane || !isLaneEdit(def, key),
    ),
  );
}

function isCellEdit(value: unknown): value is CellEdit {
  const edit = (value ?? {}) as Partial<CellEdit>;
  return (
    typeof edit.id === "string" &&
    typeof edit.field === "string" &&
    edit.value !== undefined &&
    edit.expected !== undefined
  );
}

// Edits may come straight from a request, so their shape and keys are checked here before the batch rules run on the keys as Postgres prints them.
function normalizeEdits(def: SqlGridDef, given: unknown): CellEdit[] {
  const key = resolveKeyField(def);
  if (!Array.isArray(given) || !given.every(isCellEdit)) {
    throw new SourceError("invalid_value", { field: "edits" });
  }
  const edits = given.map((item) => {
    if (!isValidFieldValue(def, key, item.id)) {
      throw new SourceError("invalid_value", { field: key });
    }
    return {
      id: normalizeRowId(def, item.id),
      field: item.field,
      value: item.value,
      expected: item.expected,
    };
  });
  const problem = validateEditBatch(
    def,
    edits,
    resolveSqlLimits(def).editLimit,
  );
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  return edits;
}

async function saveSqlEdits(
  def: SqlGridDef,
  execute: SqlExecutor,
  edit: SqlEditOptions,
  given: CellEdit[],
): Promise<SaveEditsResult> {
  const edits = normalizeEdits(def, given);
  if (edits.length === 0) {
    return { saved: true, rows: [] };
  }
  const lane = edits.some((item) => isLaneEdit(def, item.field));
  const signal = new AbortController().signal;
  const transitions =
    lane && edit.transitions ? await edit.transitions(signal) : [];
  const editable = listEditable(def, edit);
  const refused = edits.flatMap(
    (item) => validateCellEdit(def, editable, transitions, item) ?? [],
  );
  if (refused.length > 0) {
    return { saved: false, failures: refused };
  }
  const denied = (await edit.authorize?.(edits)) ?? [];
  if (denied.length > 0) {
    return { saved: false, failures: denied };
  }
  const sql = buildEditSql(def, edits);
  const [result] = await execute<EditResultRow>(sql);
  const failures = listEditFailures(sql, edits, result?.failures ?? []);
  return failures.length > 0
    ? { saved: false, failures }
    : { saved: true, rows: result?.rows ?? [] };
}

async function exportCsv(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  columns: string[] | null,
  signal: AbortSignal,
): Promise<string> {
  const stray = columns?.find((key) => !getField(def, key));
  if (stray !== undefined || columns?.length === 0) {
    throw new SourceError("unknown_field", { field: stray ?? "columns" });
  }
  const rows: GridRow[] = [];
  for await (const page of walkExportPages(def, execute, query, signal)) {
    rows.push(...page);
  }
  return encodeCsv(listExportFields(def, columns ?? undefined), rows);
}

// The application's executor runs each statement; the grid's functions read through it and never write, unless the application passes edit.
export function createSqlSource(
  def: SqlGridDef,
  given: SqlExecutor,
  { edit }: SqlSourceOptions = {},
): GridFunctions {
  const unsearchable = validateSearchFields(def);
  if (unsearchable) {
    throw new SourceError(unsearchable.code, unsearchable.params);
  }
  const limits = resolveSqlLimits(def);
  const execute = withTimeoutProblem(given, limits.statementTimeoutMs);
  const hasTotals = (def.totalFields ?? []).length > 0;
  const hasFacets = listFacetFields(def).length > 0;
  return {
    rows: ({ limit, ...query }, signal) =>
      listGridPage(def, execute, query, limit, signal),
    count: ({ exact, ...query }, signal) =>
      getGridCount(def, execute, query, exact, signal),
    ...(hasTotals
      ? {
          totals: (query, signal) =>
            listGridTotals(def, execute, query, signal),
        }
      : {}),
    ...(hasFacets
      ? {
          facets: (query, signal) =>
            listFacetCounts(def, execute, query, signal),
        }
      : {}),
    groups: (query, signal) => listGridGroups(def, execute, query, signal),
    ...(limits.exportLimit > 0
      ? {
          export: ({ columns, ...query }, signal) =>
            exportCsv(def, execute, query, columns, signal),
        }
      : {}),
    ...(edit
      ? { saveEdits: (edits) => saveSqlEdits(def, execute, edit, edits) }
      : {}),
  };
}
