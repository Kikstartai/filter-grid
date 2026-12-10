import type { BaseGridDef } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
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

export type GridDisplay = "table" | "list" | "board";

export type HistoryWrite = "push" | "replace";

export type LastWrite = "search" | "other";

export const GRID_DISPLAYS: readonly GridDisplay[] = ["table", "list", "board"];

export const DEFAULT_DISPLAY: GridDisplay = "table";

export const EDIT_DISPLAY: GridDisplay = "table";

export function normalizeDisplay(
  value: string | null | undefined,
  fallback: GridDisplay = DEFAULT_DISPLAY,
): GridDisplay {
  return GRID_DISPLAYS.find((item) => item === value) ?? fallback;
}

export interface QueryStore {
  def: BaseGridDef;
  capabilities: DataSourceCapabilities;
  defaultDisplay: GridDisplay;
  getQuery: () => QueryState;
  getDisplay: () => GridDisplay;
  getHistoryWrite: () => HistoryWrite;
  getEdit: () => boolean;
  setEdit: (edit: boolean) => void;
  getOpenRow: () => string | null;
  setOpenRow: (row: string | null, historyWrite?: HistoryWrite) => void;
  subscribe: (listener: () => void) => () => void;
  dispatch: (action: QueryAction) => void;
  setDisplay: (display: GridDisplay, historyWrite?: HistoryWrite) => void;
  endSearchRun: () => void;
  replace: (
    query: QueryState,
    display?: GridDisplay,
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
  display: GridDisplay;
  edit: boolean;
}

export type EditAvailability = "unavailable" | "grouped" | "available";

export function resolveEditAvailability(
  state: Pick<EditModeState, "query" | "display">,
  editable: boolean,
): EditAvailability {
  if (!editable || state.display !== EDIT_DISPLAY) {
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

function reuseQuery(current: QueryState, next: QueryState): QueryState {
  if (sameJson(current, next)) {
    return current;
  }
  return {
    ...next,
    filters: sameJson(current.filters, next.filters)
      ? current.filters
      : next.filters,
    sort: sameJson(current.sort, next.sort) ? current.sort : next.sort,
  };
}

export function createQueryStore(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  initial: QueryState,
  initialDisplay: GridDisplay = DEFAULT_DISPLAY,
  initialEdit = false,
  complete: QueryCompletion = keepQuery,
  editable = true,
  defaultDisplay: GridDisplay = DEFAULT_DISPLAY,
  initialRow: string | null = null,
): QueryStore {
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
        display: initialDisplay,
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
      next.display === current.display &&
      next.edit === current.edit &&
      next.row === current.row;
    if (!same) {
      store.set(next);
    }
  };
  return {
    def,
    capabilities,
    defaultDisplay,
    getQuery: () => store.get().query,
    getDisplay: () => store.get().display,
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
    setDisplay: (display, historyWrite = "push") => {
      const current = store.get();
      if (!current.edit && display !== current.display) {
        endRun();
        change({ display, historyWrite });
      }
    },
    endSearchRun: endRun,
    replace: (
      next,
      display = store.get().display,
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
        display,
        historyWrite,
        edit,
        row: normalizeRow(row),
      });
    },
  };
}
