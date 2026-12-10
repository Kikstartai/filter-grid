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
import {
  buildOptionsQuery,
  GROUP_LIMIT,
  selectOptions,
} from "./query-object.ts";
import type { QueryState } from "./query-state.ts";
import type { MoveWrite } from "./reorder.ts";
import { toWireRows, toWireValue } from "./wire-value.ts";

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

export interface RowsWant {
  count?: boolean;
  totals?: boolean;
}

export interface Summary {
  count?: number;
  totals?: TotalResult[];
}

// A request whose group is not empty asks for that group level; a limit of 0 asks for no rows, only what want names.
export interface RowsRequest extends QueryState {
  limit: number;
  want: RowsWant;
}

export interface RowsPage extends PageResult, Summary {}

export interface GroupLevel extends GroupsResult, Summary {}

export type RowsAnswer = RowsPage | GroupLevel;

export interface LanesWant {
  counts?: boolean;
  transitions?: boolean;
}

// The query holds no lane's filter: one request answers every lane asked for, and a limit of 0 asks for no rows.
export interface LanesRequest extends QueryState {
  lanes: string[];
  limit: number;
  want: LanesWant;
}

export interface LaneAnswer extends PageResult {
  lane: string;
  count?: number;
}

export interface LanesAnswer {
  lanes: LaneAnswer[];
  transitions?: [string, string][];
}

export interface ExportRequest {
  columns: string[];
  fileName: string;
}

export interface ExportInput extends QueryState, ExportRequest {}

type Answer<R> = Promise<R | Problem>;

export interface GridFunctions {
  getRows: (request: RowsRequest, signal: AbortSignal) => Answer<RowsAnswer>;
  getLanes?: (
    request: LanesRequest,
    signal: AbortSignal,
  ) => Answer<LanesAnswer>;
  getOptions?: (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ) => Answer<FieldOption[]>;
  getRow?: (key: string, signal: AbortSignal) => Answer<GridRow | null>;
  export?: (input: ExportInput, signal: AbortSignal) => Answer<void>;
  saveEdits?: (edits: CellEdit[]) => Answer<SaveEditsResult>;
  changeLane?: (writes: MoveWrite[]) => Answer<GridRow[]>;
  reorderRow?: (writes: MoveWrite[]) => Answer<GridRow[]>;
}

export type GridFeature = Exclude<keyof GridFunctions, "getRows">;

export type GridFeatures = Record<GridFeature, boolean>;

export const GRID_FEATURES: readonly GridFeature[] = [
  "getLanes",
  "getOptions",
  "getRow",
  "export",
  "saveEdits",
  "changeLane",
  "reorderRow",
];

export const ALL_FEATURES: GridFeatures = Object.fromEntries(
  GRID_FEATURES.map((feature) => [feature, true]),
) as GridFeatures;

export interface DataSource {
  capabilities: DataSourceCapabilities;
  features: GridFeatures;
  fetchPage: (
    query: QueryState,
    limit: number,
    signal: AbortSignal,
    want?: RowsWant,
  ) => Promise<RowsPage>;
  fetchSummary: (
    query: QueryState,
    want: RowsWant,
    signal: AbortSignal,
  ) => Promise<Summary>;
  fetchGroups: (
    query: QueryState,
    signal: AbortSignal,
  ) => Promise<GroupsResult>;
  fetchLanes: (
    query: QueryState,
    lanes: string[],
    limit: number,
    want: LanesWant,
    signal: AbortSignal,
  ) => Promise<LanesAnswer>;
  fetchRow: (key: string, signal: AbortSignal) => Promise<GridRow | null>;
  fetchOptions: (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ) => Promise<FieldOption[]>;
  fetchExport: (
    query: QueryState,
    request: ExportRequest,
    signal: AbortSignal,
  ) => Promise<void>;
  changeLane: (writes: MoveWrite[]) => Promise<GridRow[]>;
  reorderRow: (writes: MoveWrite[]) => Promise<GridRow[]>;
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

function isGroupLevel(answer: RowsAnswer): answer is GroupLevel {
  return "groups" in answer;
}

function toRowsPage(def: BaseGridDef, answer: RowsAnswer): RowsPage {
  if (isGroupLevel(answer)) {
    throw new Error("getRows answered a group level for a rows request");
  }
  return toWirePage(def, answer);
}

function toGroupLevel(answer: RowsAnswer): GroupLevel {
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
  const { saveEdits, changeLane, reorderRow } = functions;
  const exported = functions.export;
  const rows = (request: RowsRequest, signal: AbortSignal) =>
    answer(getRows(request, signal));
  return withLiteralFilters(
    def,
    {
      capabilities: listGridCapabilities(def, holdsAllRows),
      features,
      fetchPage: async (query, limit, signal, want = {}) =>
        toRowsPage(def, await rows({ ...query, limit, want }, signal)),
      fetchSummary: async (query, want, signal) =>
        toSummary(
          await rows(
            { ...query, group: [], cursor: null, limit: 0, want },
            signal,
          ),
        ),
      fetchGroups: async (query, signal) =>
        toGroupLevel(
          await rows({ ...query, limit: GROUP_LIMIT, want: {} }, signal),
        ),
      fetchLanes: async (query, lanes, limit, want, signal) => {
        if (!getLanes) {
          return missing("getLanes");
        }
        const answered = await answer(
          getLanes({ ...query, lanes, limit, want }, signal),
        );
        return {
          ...answered,
          lanes: answered.lanes.map((lane) => toWirePage(def, lane)),
        };
      },
      fetchRow: async (key, signal) => {
        if (!getRow) {
          return missing("getRow");
        }
        const found = await answer(getRow(key, signal));
        return found ? toWireRows(def, [found])[0] : null;
      },
      // A field's declared options are the def's, so only a field the def leaves open reaches the application.
      fetchOptions: async (field, search, signal) => {
        const asked = buildOptionsQuery(def, field, search);
        if (asked.fixed) {
          return selectOptions(asked, asked.fixed);
        }
        return getOptions
          ? answer(getOptions(field, search, signal))
          : missing("getOptions");
      },
      fetchExport: (query, request, signal) =>
        exported
          ? answer(exported({ ...query, ...request }, signal))
          : missing("export"),
      changeLane: (writes) =>
        changeLane
          ? answer(changeLane(writes)).then((rows) => toWireRows(def, rows))
          : missing("changeLane"),
      reorderRow: (writes) =>
        reorderRow
          ? answer(reorderRow(writes)).then((rows) => toWireRows(def, rows))
          : missing("reorderRow"),
      saveEdits: (edits) =>
        saveEdits
          ? answer(saveEdits(edits)).then((result) => toWireSave(def, result))
          : missing("saveEdits"),
      matchesRow: createRowMatch(def),
    },
    timeZone,
  );
}
