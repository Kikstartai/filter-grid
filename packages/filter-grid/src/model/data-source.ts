import {
  listGridCapabilities,
  type DataSourceCapabilities,
} from "./capabilities.ts";
import type { CellEdit, SaveEditsResult } from "./edits.ts";
import {
  getField,
  type BaseGridDef,
  type FieldOption,
  type GridRow,
} from "./grid-def.ts";
import { validateGridDef } from "./grid-def-validate.ts";
import { withLiteralFilters } from "./literal-source.ts";
import { createRowMatch } from "./match-row.ts";
import { isProblem, SourceError, type Problem } from "./problems.ts";
import { GROUP_LIMIT } from "./groups.ts";
import { normalizeOptionRequest, selectOptions } from "./option-search.ts";
import type { QueryState } from "./query-state.ts";
import type { MoveWrite } from "./reorder.ts";
import { toWireRows, toWireValue } from "./wire-value.ts";
import { listSourceViewTypes } from "./view-types.ts";

export interface PageResult {
  rows: GridRow[];
  nextCursor: string | null;
}

export interface LaneCount {
  lane: string;
  count: number;
}

export interface LanePage extends PageResult {
  lane: string;
}

export interface TotalAvailable {
  field: string;
  available: true;
  sum: number;
  rows: number;
}

export interface TotalUnavailable extends Problem {
  field: string;
  available: false;
}

export type TotalResult = TotalAvailable | TotalUnavailable;

export interface GroupHeader {
  value: string;
  label: string | null;
  count: number;
  sums: Record<string, number> | null;
}

export interface GroupsResult {
  groups: GroupHeader[];
  truncated: boolean;
}

export interface OptionSearch {
  query?: string;
  values?: string[];
}

export interface Summary {
  count?: number;
  totals?: TotalResult[];
}

// A request whose group is not empty asks for that group level; a limit of 0 asks for no rows, only the summaries it includes.
export interface RowsQuery extends QueryState {
  limit: number;
  includeCount?: boolean;
  includeTotals?: boolean;
}

export type SummaryIncludes = Pick<RowsQuery, "includeCount" | "includeTotals">;

export interface RowsPage extends PageResult, Summary {}

export interface GroupLevel extends GroupsResult, Summary {}

export type RowsResult = RowsPage | GroupLevel;

// The query holds no lane's filter: one request answers every lane asked for, and a limit of 0 asks for no rows.
export interface LanesQuery extends QueryState {
  lanes: string[];
  limit: number;
  includeCounts?: boolean;
  includeTransitions?: boolean;
}

export type LaneIncludes = Pick<
  LanesQuery,
  "includeCounts" | "includeTransitions"
>;

export interface LaneAnswer extends PageResult {
  lane: string;
  count?: number;
}

export interface LanesResult {
  lanes: LaneAnswer[];
  transitions?: [string, string][];
}

export interface ExportRequest {
  columns: string[];
  fileName: string;
}

export interface ExportInput extends QueryState, ExportRequest {}

type Answer<R> = Promise<R | Problem>;

export interface MoveIntent {
  key: string;
  lane?: string;
  after: string | null;
  before: string | null;
  writes: MoveWrite[];
}

export interface GridFunctions {
  getRows: (query: RowsQuery, signal: AbortSignal) => Answer<RowsResult>;
  getLanes?: (query: LanesQuery, signal: AbortSignal) => Answer<LanesResult>;
  getOptions?: (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ) => Answer<FieldOption[]>;
  getRow?: (key: string, signal: AbortSignal) => Answer<GridRow | null>;
  export?: (input: ExportInput, signal: AbortSignal) => Answer<void>;
  saveEdits?: (edits: CellEdit[]) => Answer<SaveEditsResult>;
  moveRow?: (intent: MoveIntent) => Answer<GridRow[]>;
}

export type GridFeature = Exclude<keyof GridFunctions, "getRows">;

export type GridFeatures = Record<GridFeature, boolean>;

export const GRID_FEATURES: readonly GridFeature[] = [
  "getLanes",
  "getOptions",
  "getRow",
  "export",
  "saveEdits",
  "moveRow",
];

export const ALL_FEATURES: GridFeatures = Object.fromEntries(
  GRID_FEATURES.map((feature) => [feature, true]),
) as GridFeatures;

export interface DataSource {
  capabilities: DataSourceCapabilities;
  features: GridFeatures;
  listRows: (
    query: QueryState,
    limit: number,
    signal: AbortSignal,
    includes?: SummaryIncludes,
  ) => Promise<RowsPage>;
  getSummary: (
    query: QueryState,
    includes: SummaryIncludes,
    signal: AbortSignal,
  ) => Promise<Summary>;
  listGroups: (query: QueryState, signal: AbortSignal) => Promise<GroupsResult>;
  getLanes: (
    query: QueryState,
    lanes: string[],
    limit: number,
    includes: LaneIncludes,
    signal: AbortSignal,
  ) => Promise<LanesResult>;
  getRow: (key: string, signal: AbortSignal) => Promise<GridRow | null>;
  getOptions: (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ) => Promise<FieldOption[]>;
  export: (
    query: QueryState,
    request: ExportRequest,
    signal: AbortSignal,
  ) => Promise<void>;
  moveRow: (intent: MoveIntent) => Promise<GridRow[]>;
  saveEdits: (edits: CellEdit[]) => Promise<SaveEditsResult>;
  matchesRow: (query: QueryState, row: GridRow) => boolean;
}

// A refusal may be thrown or returned; either way the store that asked holds it as a problem.
async function answer<R>(pending: Answer<R>): Promise<R> {
  const result = await pending;
  if (isProblem(result)) {
    throw new SourceError(result.code, result.params);
  }
  return result as R;
}

function missing(feature: GridFeature): Promise<never> {
  return Promise.reject(new SourceError("unsupported", { feature }));
}

function toWirePage<P extends PageResult>(def: BaseGridDef, page: P): P {
  return { ...page, rows: toWireRows(def, page.rows) };
}

function toWireSave(
  def: BaseGridDef,
  result: SaveEditsResult,
): SaveEditsResult {
  if (result.saved) {
    return { ...result, rows: toWireRows(def, result.rows) };
  }
  return {
    ...result,
    failures: result.failures.map((failure) => {
      const field = getField(def, failure.field);
      return field && "current" in failure
        ? { ...failure, current: toWireValue(field, failure.current) }
        : failure;
    }),
  };
}

export interface GridSourceOptions {
  holdsAllRows?: boolean;
  timeZone?: string;
}

function isGroupLevel(answer: RowsResult): answer is GroupLevel {
  return "groups" in answer;
}

function toRowsPage(def: BaseGridDef, answer: RowsResult): RowsPage {
  if (isGroupLevel(answer)) {
    throw new Error("getRows answered a group level for a rows request");
  }
  return toWirePage(def, answer);
}

function toGroupLevel(answer: RowsResult): GroupLevel {
  if (!isGroupLevel(answer)) {
    throw new Error("getRows answered rows for a group level request");
  }
  return answer;
}

function toSummary({ count, totals }: Summary): Summary {
  return {
    ...(count === undefined ? {} : { count }),
    ...(totals === undefined ? {} : { totals }),
  };
}

export function createGridSource(
  def: BaseGridDef,
  functions: GridFunctions,
  { holdsAllRows = false, timeZone }: GridSourceOptions = {},
): DataSource {
  const problem = validateGridDef(def);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  const features = Object.fromEntries(
    GRID_FEATURES.map((feature) => [feature, functions[feature] !== undefined]),
  ) as GridFeatures;
  const { getRows, getLanes, getOptions, getRow } = functions;
  const capabilities = listGridCapabilities(def, holdsAllRows);
  const { saveEdits, moveRow } = functions;
  const exported = functions.export;
  const rows = (query: RowsQuery, signal: AbortSignal) =>
    answer(getRows(query, signal));
  return withLiteralFilters(
    def,
    {
      capabilities: {
        ...capabilities,
        viewTypes: listSourceViewTypes(
          capabilities.viewTypes,
          features.getLanes,
        ),
      },
      features,
      listRows: async (query, limit, signal, includes = {}) =>
        toRowsPage(
          def,
          await rows({ ...query, group: [], limit, ...includes }, signal),
        ),
      getSummary: async (query, includes, signal) =>
        toSummary(
          await rows(
            { ...query, group: [], cursor: null, limit: 0, ...includes },
            signal,
          ),
        ),
      listGroups: async (query, signal) =>
        toGroupLevel(await rows({ ...query, limit: GROUP_LIMIT }, signal)),
      getLanes: async (query, lanes, limit, includes, signal) => {
        if (!getLanes) {
          return missing("getLanes");
        }
        const answered = await answer(
          getLanes({ ...query, lanes, limit, ...includes }, signal),
        );
        return {
          ...answered,
          lanes: answered.lanes.map((lane) => toWirePage(def, lane)),
        };
      },
      getRow: async (key, signal) => {
        if (!getRow) {
          return missing("getRow");
        }
        const found = await answer(getRow(key, signal));
        return found ? toWireRows(def, [found])[0] : null;
      },
      // A field's declared options are the def's, so only a field the def leaves open reaches the application.
      getOptions: async (field, search, signal) => {
        const asked = normalizeOptionRequest(def, field, search);
        if (asked.fixed) {
          return selectOptions(asked, asked.fixed);
        }
        return getOptions
          ? answer(getOptions(field, search, signal))
          : missing("getOptions");
      },
      export: (query, request, signal) =>
        exported
          ? answer(exported({ ...query, ...request }, signal))
          : missing("export"),
      moveRow: (intent) =>
        moveRow
          ? answer(moveRow(intent)).then((rows) => toWireRows(def, rows))
          : missing("moveRow"),
      saveEdits: (edits) =>
        saveEdits
          ? answer(saveEdits(edits)).then((result) => toWireSave(def, result))
          : missing("saveEdits"),
      matchesRow: createRowMatch(def),
    },
    timeZone,
  );
}
