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
  DEFAULT_EDIT_LIMIT,
  encodeCsv,
  getField,
  getReorderField,
  isCombineOr,
  listAllTransitions,
  listFacetFields,
  listFacetQueryFields,
  normalizeCellEdits,
  normalizeMoveWrites,
  selectOptions,
  SourceError,
  toBucketValue,
  toCountResult,
  toGroupsResult,
  toLaneCounts,
  toLanePages,
  toPageResult,
  toTimeoutProblem,
  toTotalResults,
  validateExportCount,
  type CellEdit,
  type CountResult,
  type FacetCount,
  type FieldOption,
  type GridFunctions,
  type GridRow,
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
  type SqlLookup,
  type SqlQuery,
} from "./sql.ts";
import { resolveSqlLimits, type SqlGridDef } from "./sql-def.ts";
import {
  buildEditSql,
  readEditResult,
  type EditResultRow,
} from "./sql-edits.ts";
import {
  buildMoveSql,
  buildTransitionsSql,
  readMoveResult,
  type MoveResultRow,
} from "./sql-moves.ts";
import type { SqlAuthorize, SqlTransitions, SqlWrite } from "./sql-write.ts";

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
  return toTotalResults(
    totalled,
    readSums(totalled.sums, row),
    Number(row.count),
  );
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

export async function listGridGroups(
  def: SqlGridDef,
  execute: SqlExecutor,
  query: QueryState,
  signal?: AbortSignal,
): Promise<GroupsResult> {
  const grouped = buildGroupsQuery(def, query);
  const rows = await execute<GroupRow>(printGroupSql(def, grouped), signal);
  return toGroupsResult(
    grouped,
    getField(def, grouped.by.field),
    rows.map((row) => ({
      value: toBucketValue(grouped.by, row.value),
      raw: row.value,
      label: readLabel(row.label),
      count: Number(row.count),
      sums: readSums(grouped.sums, row),
    })),
  );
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
  authorize?: SqlAuthorize;
  editLimit?: number;
}

export interface SqlSourceOptions {
  edit?: SqlEditOptions;
  lookups?: Record<string, SqlLookup>;
  exportCeiling?: number;
}

function withTimeoutProblem(execute: SqlExecutor, ms: number): SqlExecutor {
  return async <T extends object>(sql: SqlQuery, signal?: AbortSignal) => {
    try {
      return await execute<T>(sql, signal);
    } catch (error) {
      throw toTimeoutProblem(error, signal?.aborted ?? false, ms) ?? error;
    }
  };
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

// Every write, a save or a move, passes the application's one authorize hook once core has read its list, so a lane change is authorized alike whether it is an edit or a move.
async function authorizeWrite(
  edit: SqlEditOptions,
  write: SqlWrite,
): Promise<void> {
  const refused = (await edit.authorize?.(write)) ?? null;
  if (refused) {
    throw new SourceError(refused.code, refused.params);
  }
}

async function writeSqlMove(
  def: SqlGridDef,
  execute: SqlExecutor,
  edit: SqlEditOptions,
  given: MoveWrite[],
): Promise<GridRow[]> {
  const writes = normalizeMoveWrites(def, given);
  await authorizeWrite(edit, { type: "move", writes });
  const [result] = await execute<MoveResultRow>(
    buildMoveSql(def, writes, edit.transitions ?? null),
  );
  return readMoveResult(result);
}

async function saveSqlEdits(
  def: SqlGridDef,
  execute: SqlExecutor,
  edit: SqlEditOptions,
  given: CellEdit[],
): Promise<SaveEditsResult> {
  const editLimit = edit.editLimit ?? DEFAULT_EDIT_LIMIT;
  const edits = normalizeCellEdits(def, given, { editLimit });
  if (edits.length === 0) {
    return { saved: true, rows: [] };
  }
  await authorizeWrite(edit, { type: "edits", edits });
  const [result] = await execute<EditResultRow>(
    buildEditSql(def, edits, {
      fields: edit.fields,
      transitions: edit.transitions ?? null,
      editLimit,
    }),
  );
  return readEditResult(result);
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
  return encodeCsv(exported.fields, rows);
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
    ...(edit && getReorderField(def) !== null
      ? {
          reorderRow: (writes: MoveWrite[]) =>
            writeSqlMove(def, execute, edit, writes),
        }
      : {}),
  };
}
