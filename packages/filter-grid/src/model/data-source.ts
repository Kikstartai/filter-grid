import {
  listGridCapabilities,
  type DataSourceCapabilities,
} from "./capabilities.ts";
import { CSV_BOM, type ExportRequest } from "./csv.ts";
import type { CellEdit, SaveEditsResult } from "./edits.ts";
import {
  getField,
  listCountedFacetFields,
  type BaseGridDef,
  type FieldOption,
  type GridRow,
} from "./grid-def.ts";
import { validateGridDef } from "./grid-def-validate.ts";
import { withLiteralFilters } from "./literal-filters.ts";
import { createRowMatch } from "./match-row.ts";
import { isProblem, SourceError, type Problem } from "./problems.ts";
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

export interface FacetCount {
  field: string;
  value: string;
  count: number;
  sums?: Record<string, number>;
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

export interface RowsInput extends QueryState {
  limit: number;
}

export interface LaneCountsInput extends QueryState {
  lanes: string[];
}

export interface LaneRowsInput extends QueryState {
  lanes: string[];
  limit: number;
}

export interface FacetsInput extends QueryState {
  fields: string[];
}

export interface ExportInput extends QueryState {
  columns: string[] | null;
}

type Answer<R> = Promise<R | Problem>;

export interface GridFunctions {
  rows: (query: RowsInput, signal: AbortSignal) => Answer<PageResult>;
  row?: (key: string, signal: AbortSignal) => Answer<GridRow | null>;
  count?: (query: QueryState, signal: AbortSignal) => Answer<number>;
  laneCounts?: (
    query: LaneCountsInput,
    signal: AbortSignal,
  ) => Answer<LaneCount[]>;
  laneRows?: (query: LaneRowsInput, signal: AbortSignal) => Answer<LanePage[]>;
  totals?: (query: QueryState, signal: AbortSignal) => Answer<TotalResult[]>;
  facets?: (query: FacetsInput, signal: AbortSignal) => Answer<FacetCount[]>;
  options?: (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ) => Answer<FieldOption[]>;
  groups?: (query: QueryState, signal: AbortSignal) => Answer<GroupsResult>;
  export?: (query: ExportInput, signal: AbortSignal) => Answer<string>;
  saveEdits?: (edits: CellEdit[]) => Answer<SaveEditsResult>;
  changeLane?: (writes: MoveWrite[]) => Answer<GridRow[]>;
  reorderRow?: (writes: MoveWrite[]) => Answer<GridRow[]>;
  transitions?: (signal: AbortSignal) => Answer<[string, string][]>;
}

export type GridFeature = Exclude<keyof GridFunctions, "rows">;

export type GridFeatures = Record<GridFeature, boolean>;

export const GRID_FEATURES: readonly GridFeature[] = [
  "row",
  "count",
  "laneCounts",
  "laneRows",
  "totals",
  "facets",
  "options",
  "groups",
  "export",
  "saveEdits",
  "changeLane",
  "reorderRow",
  "transitions",
];

export const ALL_FEATURES: GridFeatures = Object.fromEntries(
  GRID_FEATURES.map((feature) => [feature, true]),
) as GridFeatures;

export interface QueryMapping {
  fetch: (query: QueryState) => QueryState;
  check: (query: QueryState) => QueryState;
}

export interface DataSource {
  capabilities: DataSourceCapabilities;
  features: GridFeatures;
  fetchPage: (
    query: QueryState,
    limit: number,
    signal: AbortSignal,
  ) => Promise<PageResult>;
  fetchRow: (key: string, signal: AbortSignal) => Promise<GridRow | null>;
  fetchCount: (query: QueryState, signal: AbortSignal) => Promise<number>;
  fetchLaneCounts: (
    query: QueryState,
    lanes: string[],
    signal: AbortSignal,
  ) => Promise<LaneCount[]>;
  fetchLaneRows: (
    query: QueryState,
    lanes: string[],
    limit: number,
    signal: AbortSignal,
  ) => Promise<LanePage[]>;
  fetchTotals: (
    query: QueryState,
    signal: AbortSignal,
  ) => Promise<TotalResult[]>;
  fetchFacets: (
    query: QueryState,
    fields: string[],
    signal: AbortSignal,
  ) => Promise<FacetCount[]>;
  fetchOptions: (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ) => Promise<FieldOption[]>;
  fetchGroups: (
    query: QueryState,
    signal: AbortSignal,
  ) => Promise<GroupsResult>;
  fetchExport: (
    query: QueryState,
    request: ExportRequest,
    signal: AbortSignal,
  ) => Promise<string>;
  fetchTransitions: (signal: AbortSignal) => Promise<[string, string][]>;
  changeLane: (writes: MoveWrite[]) => Promise<GridRow[]>;
  reorderRow: (writes: MoveWrite[]) => Promise<GridRow[]>;
  saveEdits: (edits: CellEdit[]) => Promise<SaveEditsResult>;
  matchesRow: (query: QueryState, row: GridRow) => boolean;
}

// Every member that takes a query is listed here once, so a wrapper that rewrites queries cannot miss one.
export function mapSourceQueries(
  source: DataSource,
  { fetch, check }: QueryMapping,
): DataSource {
  const { capabilities } = source;
  // The row test is cached per query, so the rewritten query must be the same object each time a row is tested.
  const matched = new WeakMap<QueryState, QueryState>();
  return {
    ...source,
    capabilities: {
      ...capabilities,
      allows: (query) => capabilities.allows(check(query)),
    },
    fetchPage: (query, limit, signal) =>
      source.fetchPage(fetch(query), limit, signal),
    fetchCount: (query, signal) => source.fetchCount(fetch(query), signal),
    fetchLaneCounts: (query, lanes, signal) =>
      source.fetchLaneCounts(fetch(query), lanes, signal),
    fetchLaneRows: (query, lanes, limit, signal) =>
      source.fetchLaneRows(fetch(query), lanes, limit, signal),
    fetchTotals: (query, signal) => source.fetchTotals(fetch(query), signal),
    fetchFacets: (query, fields, signal) =>
      source.fetchFacets(fetch(query), fields, signal),
    fetchGroups: (query, signal) => source.fetchGroups(fetch(query), signal),
    fetchExport: (query, request, signal) =>
      source.fetchExport(fetch(query), request, signal),
    matchesRow: (query, row) => {
      const fetched = matched.get(query) ?? fetch(query);
      matched.set(query, fetched);
      return source.matchesRow(fetched, row);
    },
  };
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
  features.facets &&= listCountedFacetFields(def).length > 0;
  const { row, count, laneCounts, laneRows, totals, facets, options, groups } =
    functions;
  const { transitions } = functions;
  const { saveEdits, changeLane, reorderRow } = functions;
  const exported = functions.export;
  const all = listGridCapabilities(def, holdsAllRows);
  const capabilities = features.groups
    ? all
    : {
        ...all,
        groupFields: [],
        allows: (query: QueryState) =>
          query.group.length === 0 && all.allows(query),
      };
  return withLiteralFilters(
    def,
    {
      capabilities,
      features,
      fetchPage: async (query, limit, signal) =>
        toWirePage(
          def,
          await answer(functions.rows({ ...query, limit }, signal)),
        ),
      fetchRow: async (key, signal) => {
        if (!row) {
          return missing("row");
        }
        const found = await answer(row(key, signal));
        return found ? toWireRows(def, [found])[0] : null;
      },
      fetchCount: (query, signal) =>
        count ? answer(count(query, signal)) : missing("count"),
      fetchLaneCounts: (query, lanes, signal) =>
        laneCounts
          ? answer(laneCounts({ ...query, lanes }, signal))
          : missing("laneCounts"),
      fetchLaneRows: (query, lanes, limit, signal) =>
        laneRows
          ? answer(laneRows({ ...query, lanes, limit }, signal)).then((pages) =>
              pages.map((page) => toWirePage(def, page)),
            )
          : missing("laneRows"),
      fetchTotals: (query, signal) =>
        totals ? answer(totals(query, signal)) : missing("totals"),
      fetchFacets: (query, fields, signal) =>
        facets
          ? answer(facets({ ...query, fields }, signal))
          : missing("facets"),
      fetchOptions: (field, search, signal) =>
        options ? answer(options(field, search, signal)) : missing("options"),
      fetchGroups: (query, signal) =>
        groups ? answer(groups(query, signal)) : missing("groups"),
      fetchExport: async (query, request, signal) => {
        if (!exported) {
          return missing("export");
        }
        const columns = request.columns ?? null;
        const text = await answer(exported({ ...query, columns }, signal));
        return text.startsWith(CSV_BOM) ? text : `${CSV_BOM}${text}`;
      },
      fetchTransitions: (signal) =>
        transitions ? answer(transitions(signal)) : missing("transitions"),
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
