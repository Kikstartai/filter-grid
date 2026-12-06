import {
  buildCountQuery,
  buildExportQuery,
  buildFacetsQuery,
  buildGroupsQuery,
  buildLaneCountsQuery,
  buildLaneRowsQuery,
  buildOptionsQuery,
  buildRowsQuery,
  buildTotalsQuery,
  encodeCsv,
  getField,
  isCombineOr,
  isLaneEdit,
  isValidFieldValue,
  listAllTransitions,
  listEditableFields,
  normalizeMoveWrites,
  normalizeRowKey,
  listFacetFields,
  listFacetQueryFields,
  resolveKeyField,
  selectOptions,
  SourceError,
  toBucketValue,
  toCountResult,
  toGroupValue,
  toLaneCounts,
  toLanePages,
  toPageResult,
  validateCellEdit,
  validateEditBatch,
  validateExportCount,
  type BaseFieldDef,
  type CellEdit,
  type CountResult,
  type EditFailure,
  type FacetCount,
  type FieldOption,
  type GridFunctions,
  type GridRow,
  type GroupHeader,
  type GroupsQuery,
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
  validateSearchFields,
} from "@kikstart/filter-grid";

import {
  buildEditSql,
  listEditFailures,
  printCountSql,
  printExportSql,
  printFacetSql,
  printGroupSql,
  groupLaneRows,
  printLaneCountsSql,
  printLaneRowsSql,
  printOptionsSql,
  printRowsSql,
  printTotalsSql,
  sumColumn,
  type EditResultRow,
  type SqlLookup,
  type SqlQuery,
} from "./sql.ts";
import { resolveSqlLimits, type SqlGridDef } from "./sql-def.ts";
import {
  buildMoveSql,
  buildTransitionsSql,
  readMoveResult,
  type MoveResultRow,
  type SqlTransitions,
} from "./sql-moves.ts";

export const QUERY_CANCELED = "57014";

export type SqlExecutor = <T extends object>(
  sql: SqlQuery,
  signal?: AbortSignal,
) => Promise<T[]>;

type SummedRow = Record<string, string | number | null>;

function readSums(sums: string[], row: SummedRow): Record<string, number> {
  return Object.fromEntries(
    sums.map((field) => [field, Number(row[sumColumn(field)])]),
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
  const read = buildRowsQuery(def, query, limit);
  const rows = await execute<GridRow>(
    printRowsSql(def, read, isCombineOr(query)),
    signal,
  );
  return toPageResult(def, query, read, rows);
}

export async function getGridCount(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  exact: boolean,
  signal?: AbortSignal,
): Promise<CountResult> {
  const counted = buildCountQuery(def, query, exact);
  const [row] = await execute<{ count: number }>(
    printCountSql(def, counted),
    signal,
  );
  return toCountResult(Number(row.count), counted.cap);
}

export async function listLaneCounts(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  lanes: string[],
  signal?: AbortSignal,
): Promise<LaneCount[]> {
  const counted = buildLaneCountsQuery(def, query, lanes);
  const rows = await execute<{ lane: string; count: number }>(
    printLaneCountsSql(def, counted),
    signal,
  );
  return toLaneCounts(
    counted,
    new Map(rows.map((row) => [String(row.lane), Number(row.count)])),
  );
}

export async function listLaneRows(
  def: SqlGridDef,
  execute: SqlExecutor,
  { lanes, limit, ...query }: LaneRowsInput,
  signal?: AbortSignal,
): Promise<LanePage[]> {
  const read = buildLaneRowsQuery(def, query, lanes, limit);
  const rows = await execute<GridRow>(printLaneRowsSql(def, read), signal);
  return toLanePages(def, query, read, groupLaneRows(rows));
}

export async function listGridTotals(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<TotalResult[]> {
  const totalled = buildTotalsQuery(def, query);
  if (totalled.sums.length === 0) {
    return [];
  }
  const [row] = await execute<SummedRow>(printTotalsSql(def, totalled), signal);
  const sums = readSums(totalled.sums, row);
  return totalled.sums.map((field) => ({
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
  fields: string[],
  signal?: AbortSignal,
): Promise<FacetCount[]> {
  const perField = await Promise.all(
    listFacetQueryFields(def, fields).map(async (key) => {
      const faceted = buildFacetsQuery(def, query, key);
      const rows = await execute<SummedRow>(
        printFacetSql(def, faceted),
        signal,
      );
      return rows.map(
        (row): FacetCount => ({
          field: key,
          value: toBucketValue(faceted.field, row.value),
          count: Number(row.count),
          sums: readSums(faceted.sums, row),
        }),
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
  grouped: GroupsQuery,
  row: GroupRow,
  value: string,
): GroupHeader {
  return {
    value,
    label: readLabel(row.label),
    count: Number(row.count),
    capped: false,
    sums: readSums(grouped.sums, row),
  };
}

export async function listGridGroups(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  const grouped = buildGroupsQuery(def, query);
  const rows = await execute<GroupRow>(printGroupSql(def, grouped), signal);
  const field = getField(def, grouped.by.field);
  return {
    groups: rows.slice(0, grouped.limit).flatMap((row) => {
      const value = toGroupValue(field, row.value);
      return value === null ? [] : [toGroupHeader(grouped, row, value)];
    }),
    truncated: rows.length > grouped.limit,
  };
}

export async function listGridOptions(
  def: SqlGridDef,
  execute: SqlExecutor,
  field: string,
  search: OptionSearch,
  lookups: Record<string, SqlLookup>,
  signal?: AbortSignal,
): Promise<FieldOption[]> {
  const asked = buildOptionsQuery(def, field, search);
  if (asked.fixed) {
    return selectOptions(asked, asked.fixed);
  }
  const lookup = Object.hasOwn(lookups, field) ? lookups[field] : null;
  const rows = await execute<FieldOption>(
    printOptionsSql(def, asked, lookup),
    signal,
  );
  return rows.map((row) => ({
    value: String(row.value),
    label: String(row.label),
  }));
}

export interface SqlEditOptions {
  fields: string[];
  transitions?: SqlTransitions;
  authorize?: (edits: CellEdit[]) => EditFailure[] | Promise<EditFailure[]>;
}

export interface SqlSourceOptions {
  edit?: SqlEditOptions;
  lookups?: Record<string, SqlLookup>;
  exportCeiling?: number;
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
      id: normalizeRowKey(def, item.id),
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

async function listSqlTransitions(
  def: SqlGridDef,
  execute: SqlExecutor,
  edit: SqlEditOptions,
  signal: AbortSignal,
): Promise<[string, string][]> {
  if (!edit.transitions) {
    return listAllTransitions(def);
  }
  const rows = await execute<{ from: string; to: string }>(
    buildTransitionsSql(edit.transitions),
    signal,
  );
  return rows.map((row) => [String(row.from), String(row.to)]);
}

async function writeSqlMove(
  def: SqlGridDef,
  execute: SqlExecutor,
  edit: SqlEditOptions,
  given: MoveWrite[],
): Promise<GridRow[]> {
  const writes = normalizeMoveWrites(def, given);
  const [result] = await execute<MoveResultRow>(
    buildMoveSql(def, writes, edit.transitions ?? null),
  );
  return readMoveResult(result, writes);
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
  const transitions = lane
    ? await listSqlTransitions(def, execute, edit, signal)
    : [];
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
  ceiling?: number,
): Promise<string> {
  const exported = buildExportQuery(def, query, columns, ceiling);
  const [counted] = await execute<{ count: number }>(
    printCountSql(def, exported.count),
    signal,
  );
  const refused = validateExportCount(
    exported,
    toCountResult(Number(counted.count), exported.count.cap),
  );
  if (refused) {
    throw refused;
  }
  const rows = await execute<GridRow>(
    printExportSql(def, exported, isCombineOr(query)),
    signal,
  );
  return encodeCsv(
    exported.columns.map((key) => getField(def, key) as BaseFieldDef),
    rows,
  );
}

// The application's executor runs each statement; the grid's functions read through it and never write, unless the application passes edit.
export function createSqlSource(
  def: SqlGridDef,
  given: SqlExecutor,
  { edit, lookups = {}, exportCeiling }: SqlSourceOptions = {},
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
    ...(def.laneField !== undefined
      ? {
          laneCounts: (
            { lanes, ...query }: LaneCountsInput,
            signal: AbortSignal,
          ) => listLaneCounts(def, execute, query, lanes, signal),
          laneRows: (input: LaneRowsInput, signal: AbortSignal) =>
            listLaneRows(def, execute, input, signal),
        }
      : {}),
    ...(hasTotals
      ? {
          totals: (query, signal) =>
            listGridTotals(def, execute, query, signal),
        }
      : {}),
    ...(hasFacets
      ? {
          facets: ({ fields, ...query }, signal) =>
            listFacetCounts(def, execute, query, fields, signal),
        }
      : {}),
    options: (field, search, signal) =>
      listGridOptions(def, execute, field, search, lookups, signal),
    groups: (query, signal) => listGridGroups(def, execute, query, signal),
    export: ({ columns, ...query }, signal) =>
      exportCsv(def, execute, query, columns, signal, exportCeiling),
    ...(edit
      ? { saveEdits: (edits) => saveSqlEdits(def, execute, edit, edits) }
      : {}),
    ...(edit && def.laneField !== undefined
      ? {
          changeLane: (writes: MoveWrite[]) =>
            writeSqlMove(def, execute, edit, writes),
          transitions: (signal: AbortSignal) =>
            listSqlTransitions(def, execute, edit, signal),
        }
      : {}),
    ...(edit && def.reorderField !== undefined
      ? {
          reorderRow: (writes: MoveWrite[]) =>
            writeSqlMove(def, execute, edit, writes),
        }
      : {}),
  };
}
