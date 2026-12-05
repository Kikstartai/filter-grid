import {
  listGridCapabilities,
  type DataSourceCapabilities,
} from "./capabilities.ts";
import { CSV_BOM, type ExportRequest } from "./csv.ts";
import type { CellEdit, SaveEditsResult } from "./edits.ts";
import {
  listSearchFields,
  validateSearchFields,
  type BaseGridDef,
  type FieldOption,
  type GridRow,
} from "./grid-def.ts";
import { withLiteralFilters } from "./literal-filters.ts";
import { createRowMatch } from "./match-row.ts";
import { isProblem, SourceError, type Problem } from "./problems.ts";
import type { QueryState } from "./query-state.ts";
import type { RowMove } from "./reorder.ts";

export interface PageResult {
  rows: GridRow[];
  nextCursor: string | null;
}

export interface CountResult {
  count: number;
  capped: boolean;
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
  capped: boolean;
  sums: Record<string, number> | null;
  children?: GroupHeader[];
}

export interface GroupsResult {
  groups: GroupHeader[];
  truncated: boolean;
}

export interface OptionSearch {
  query?: string;
  value?: string;
}

export interface PageQuery extends QueryState {
  limit: number;
}

export interface CountQuery extends QueryState {
  exact: boolean;
}

export interface ExportQuery extends QueryState {
  columns: string[] | null;
}

type Answer<R> = Promise<R | Problem>;

export interface GridFunctions {
  rows: (query: PageQuery, signal: AbortSignal) => Answer<PageResult>;
  count?: (query: CountQuery, signal: AbortSignal) => Answer<CountResult>;
  totals?: (query: QueryState, signal: AbortSignal) => Answer<TotalResult[]>;
  facets?: (query: QueryState, signal: AbortSignal) => Answer<FacetCount[]>;
  options?: (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ) => Answer<FieldOption[]>;
  groups?: (query: QueryState, signal: AbortSignal) => Answer<GroupsResult>;
  export?: (query: ExportQuery, signal: AbortSignal) => Answer<string>;
  saveEdits?: (edits: CellEdit[]) => Answer<SaveEditsResult>;
  changeLane?: (id: string, to: string) => Answer<GridRow>;
  reorderRow?: (move: RowMove) => Answer<GridRow[]>;
  transitions?: (signal: AbortSignal) => Answer<[string, string][]>;
}

export type GridFeature = Exclude<keyof GridFunctions, "rows">;

export type GridFeatures = Record<GridFeature, boolean>;

export const GRID_FEATURES: readonly GridFeature[] = [
  "count",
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
  fetchCount: (
    query: QueryState,
    exact: boolean,
    signal: AbortSignal,
  ) => Promise<CountResult>;
  fetchTotals: (
    query: QueryState,
    signal: AbortSignal,
  ) => Promise<TotalResult[]>;
  fetchFacets: (
    query: QueryState,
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
  changeLane: (id: string, to: string) => Promise<GridRow>;
  reorderRow: (move: RowMove) => Promise<GridRow[]>;
  saveEdits: (edits: CellEdit[]) => Promise<SaveEditsResult>;
  matchesRow: (query: QueryState, row: GridRow) => boolean;
}

// Every member that takes a query is listed here once, so a wrapper that rewrites queries cannot miss one.
export function mapSourceQueries(
  source: DataSource,
  { fetch, check }: QueryMapping,
): DataSource {
  const { capabilities } = source;
  return {
    ...source,
    capabilities: {
      ...capabilities,
      allows: (query) => capabilities.allows(check(query)),
    },
    fetchPage: (query, limit, signal) =>
      source.fetchPage(fetch(query), limit, signal),
    fetchCount: (query, exact, signal) =>
      source.fetchCount(fetch(query), exact, signal),
    fetchTotals: (query, signal) => source.fetchTotals(fetch(query), signal),
    fetchFacets: (query, signal) => source.fetchFacets(fetch(query), signal),
    fetchGroups: (query, signal) => source.fetchGroups(fetch(query), signal),
    fetchExport: (query, request, signal) =>
      source.fetchExport(fetch(query), request, signal),
    matchesRow: (query, row) => source.matchesRow(fetch(query), row),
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

export interface ServerSourceOptions {
  timeZone?: string;
}

export function createServerSource(
  def: BaseGridDef,
  functions: GridFunctions,
  { timeZone }: ServerSourceOptions = {},
): DataSource {
  const unsearchable = validateSearchFields(def);
  if (unsearchable) {
    throw new SourceError(unsearchable.code, unsearchable.params);
  }
  const features = Object.fromEntries(
    GRID_FEATURES.map((feature) => [feature, functions[feature] !== undefined]),
  ) as GridFeatures;
  const { count, totals, facets, options, groups, transitions } = functions;
  const { saveEdits, changeLane, reorderRow } = functions;
  const exported = functions.export;
  const all = listGridCapabilities(def);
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
      fetchPage: (query, limit, signal) =>
        answer(functions.rows({ ...query, limit }, signal)),
      fetchCount: (query, exact, signal) =>
        count ? answer(count({ ...query, exact }, signal)) : missing("count"),
      fetchTotals: (query, signal) =>
        totals ? answer(totals(query, signal)) : missing("totals"),
      fetchFacets: (query, signal) =>
        facets ? answer(facets(query, signal)) : missing("facets"),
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
      changeLane: (id, to) =>
        changeLane ? answer(changeLane(id, to)) : missing("changeLane"),
      reorderRow: (move) =>
        reorderRow ? answer(reorderRow(move)) : missing("reorderRow"),
      saveEdits: (edits) =>
        saveEdits ? answer(saveEdits(edits)) : missing("saveEdits"),
      matchesRow: createRowMatch(def, listSearchFields(def)),
    },
    timeZone,
  );
}

// The inverse of createServerSource: a source's reads as grid functions, for an application that keeps rows in the browser yet wants a server grid's shape, and for tests that spy on a source.
export function toGridFunctions(source: DataSource): GridFunctions {
  return {
    rows: (query, signal) => source.fetchPage(query, query.limit, signal),
    count: (query, signal) => source.fetchCount(query, query.exact, signal),
    totals: (query, signal) => source.fetchTotals(query, signal),
    facets: (query, signal) => source.fetchFacets(query, signal),
    options: (field, search, signal) =>
      source.fetchOptions(field, search, signal),
    groups: (query, signal) => source.fetchGroups(query, signal),
    export: (query, signal) =>
      source.fetchExport(
        query,
        { columns: query.columns ?? undefined },
        signal,
      ),
    saveEdits: (edits) => source.saveEdits(edits),
    changeLane: (id, to) => source.changeLane(id, to),
    reorderRow: (move) => source.reorderRow(move),
    transitions: (signal) => source.fetchTransitions(signal),
  };
}
