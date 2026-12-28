import type { BaseGridDef } from "./grid-def.ts";
import type { Filter, QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import {
  applyAction,
  defaultQuery,
  validateUserQuery,
  type QueryAction,
} from "./query-actions.ts";
import { sameJson } from "./load.ts";
import { normalizeOpenRowKey } from "./open-row.ts";
import { createStore } from "./store.ts";
import {
  normalizeViewType,
  VIEW_TYPES,
  type GridViewType,
} from "./view-types.ts";

export type HistoryWrite = "push" | "replace";

export type LastWrite = "search" | "other";

export interface QueryStore {
  def: BaseGridDef;
  capabilities: DataSourceCapabilities;
  defaultViewType: GridViewType;
  getQuery: () => QueryState;
  getViewType: () => GridViewType;
  getHistoryWrite: () => HistoryWrite;
  getEdit: () => boolean;
  setEdit: (edit: boolean) => void;
  getOpenRow: () => string | null;
  setOpenRow: (row: string | null, historyWrite?: HistoryWrite) => void;
  subscribe: (listener: () => void) => () => void;
  dispatch: (action: QueryAction) => void;
  setViewType: (viewType: GridViewType, historyWrite?: HistoryWrite) => void;
  endSearchRun: () => void;
  replace: (
    query: QueryState,
    viewType?: GridViewType,
    historyWrite?: HistoryWrite,
    edit?: boolean,
    row?: string | null,
  ) => void;
}

export function normalizeQuery(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  query: QueryState,
): QueryState {
  return validateUserQuery(def, capabilities, query) === null
    ? query
    : defaultQuery(def);
}

function isTypedSearch(action: QueryAction): boolean {
  if (action.type === "batch") {
    return action.actions.length > 0 && action.actions.every(isTypedSearch);
  }
  return action.type === "setSearch";
}

// A search applied as the user types pushes once per typing run and replaces after that, so Back skips the half-typed words.
export function resolveHistoryWrite(
  action: QueryAction,
  previous: LastWrite,
): HistoryWrite {
  return isTypedSearch(action) && previous === "search" ? "replace" : "push";
}

interface QueryStoreState extends EditModeState {
  historyWrite: HistoryWrite;
  row: string | null;
}

export interface EditModeState {
  query: QueryState;
  viewType: GridViewType;
  edit: boolean;
}

export type EditAvailability = "unavailable" | "grouped" | "available";

export function resolveEditAvailability(
  state: Pick<EditModeState, "query" | "viewType">,
  editable: boolean,
): EditAvailability {
  if (!editable || !VIEW_TYPES[state.viewType].editing) {
    return "unavailable";
  }
  return state.query.group.length > 0 ? "grouped" : "available";
}

export function normalizeEdit<T extends EditModeState>(
  state: T,
  editable = true,
): T {
  const edit =
    state.edit && resolveEditAvailability(state, editable) === "available";
  return edit === state.edit ? state : { ...state, edit };
}

export type QueryCompletion = (query: QueryState) => QueryState;

function keepQuery(query: QueryState): QueryState {
  return query;
}

// An address lists the filters in the def's order and the store in the order they were added, and both ask for the same rows.
function sameFilterSet(a: Filter[], b: Filter[]): boolean {
  const list = (filters: Filter[]) =>
    filters.map((filter) => JSON.stringify(filter)).sort();
  return sameJson(list(a), list(b));
}

function reuseQuery(current: QueryState, next: QueryState): QueryState {
  const reused = {
    ...next,
    filters: sameFilterSet(current.filters, next.filters)
      ? current.filters
      : next.filters,
    sort: sameJson(current.sort, next.sort) ? current.sort : next.sort,
  };
  return sameJson(current, reused) ? current : reused;
}

export function createQueryStore(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  initial: QueryState,
  initialViewType?: GridViewType,
  initialEdit = false,
  complete: QueryCompletion = keepQuery,
  editable = true,
  wantedDefaultViewType?: GridViewType,
  initialRow: string | null = null,
): QueryStore {
  const defaultViewType = normalizeViewType(
    capabilities,
    wantedDefaultViewType,
  );
  const toOffered = (viewType: GridViewType | undefined) =>
    normalizeViewType(capabilities, viewType, defaultViewType);
  let lastWrite: LastWrite = "other";
  const endRun = () => {
    lastWrite = "other";
  };
  const normalizeRow = (row: string | null) =>
    row === null ? null : normalizeOpenRowKey(def, row);
  const store = createStore<QueryStoreState>(
    normalizeEdit(
      {
        query: complete(normalizeQuery(def, capabilities, initial)),
        viewType: toOffered(initialViewType),
        historyWrite: "replace",
        edit: initialEdit,
        row: normalizeRow(initialRow),
      },
      editable,
    ),
  );
  // Every query the store takes passes through completion in the same change, so a required filter never leaves for one emit and its history write is kept.
  const change = (patch: Partial<QueryStoreState>) => {
    const current = store.get();
    const completed = patch.query
      ? { ...patch, query: reuseQuery(current.query, complete(patch.query)) }
      : patch;
    const next = normalizeEdit({ ...current, ...completed }, editable);
    const same =
      next.query === current.query &&
      next.viewType === current.viewType &&
      next.edit === current.edit &&
      next.row === current.row;
    if (!same) {
      store.set(next);
    }
  };
  return {
    def,
    capabilities,
    defaultViewType,
    getQuery: () => store.get().query,
    getViewType: () => store.get().viewType,
    getHistoryWrite: () => store.get().historyWrite,
    getEdit: () => store.get().edit,
    setEdit: (edit) => {
      if (edit !== store.get().edit) {
        endRun();
        change({ edit, historyWrite: "push" });
      }
    },
    getOpenRow: () => store.get().row,
    setOpenRow: (key, historyWrite = "push") => {
      const row = normalizeRow(key);
      if (row !== store.get().row) {
        change({ row, historyWrite });
      }
    },
    subscribe: store.subscribe,
    dispatch: (action) => {
      const { query, edit } = store.get();
      if (edit) {
        return;
      }
      const next = applyAction(def, query, action, capabilities);
      if (next !== query) {
        const historyWrite = resolveHistoryWrite(action, lastWrite);
        lastWrite = isTypedSearch(action) ? "search" : "other";
        change({ query: next, historyWrite });
      }
    },
    setViewType: (wanted, historyWrite = "push") => {
      const viewType = toOffered(wanted);
      const current = store.get();
      if (!current.edit && viewType !== current.viewType) {
        endRun();
        change({ viewType, historyWrite });
      }
    },
    endSearchRun: endRun,
    replace: (
      next,
      viewType = store.get().viewType,
      historyWrite = "replace",
      edit = store.get().edit,
      row = store.get().row,
    ) => {
      endRun();
      change({
        query: reuseQuery(
          store.get().query,
          normalizeQuery(def, capabilities, next),
        ),
        viewType: toOffered(viewType),
        historyWrite,
        edit,
        row: normalizeRow(row),
      });
    },
  };
}
