import type { BaseGridDef } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import {
  applyAction,
  defaultQuery,
  type QueryAction,
} from "./query-actions.ts";
import { toLiteralQuery } from "./literal-filters.ts";
import { sameJson } from "./load.ts";
import { validateQueryValues } from "./query-validate.ts";
import { createStore } from "./store.ts";

export type GridView = "grid" | "list" | "board";

export type HistoryWrite = "push" | "replace";

export const GRID_VIEWS: readonly GridView[] = ["grid", "list", "board"];

export interface QueryStore {
  def: BaseGridDef;
  capabilities: DataSourceCapabilities;
  getQuery: () => QueryState;
  getView: () => GridView;
  getHistoryWrite: () => HistoryWrite;
  getEdit: () => boolean;
  setEdit: (edit: boolean) => void;
  subscribe: (listener: () => void) => () => void;
  dispatch: (action: QueryAction) => void;
  setView: (view: GridView, historyWrite?: HistoryWrite) => void;
  replace: (
    query: QueryState,
    view?: GridView,
    historyWrite?: HistoryWrite,
    edit?: boolean,
  ) => void;
}

export function normalizeQuery(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  query: QueryState,
): QueryState {
  const usable =
    capabilities.canRun(query) &&
    validateQueryValues(def, toLiteralQuery(def, query, null)) === null;
  return usable ? query : defaultQuery(def);
}

function resolveHistoryWrite(action: QueryAction): HistoryWrite {
  return action.type === "setSearch" || action.type === "clearSearch"
    ? "replace"
    : "push";
}

interface QueryStoreState extends EditModeState {
  historyWrite: HistoryWrite;
}

export interface EditModeState {
  query: QueryState;
  view: GridView;
  edit: boolean;
}

export function normalizeEdit<T extends EditModeState>(state: T): T {
  const edit =
    state.edit && state.view === "grid" && state.query.group.length === 0;
  return edit === state.edit ? state : { ...state, edit };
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
  initialView: GridView = "grid",
  initialEdit = false,
): QueryStore {
  const store = createStore<QueryStoreState>(
    normalizeEdit({
      query: normalizeQuery(def, capabilities, initial),
      view: initialView,
      historyWrite: "replace",
      edit: initialEdit,
    }),
  );
  const change = (patch: Partial<QueryStoreState>) => {
    const current = store.get();
    const next = normalizeEdit({ ...current, ...patch });
    const same =
      next.query === current.query &&
      next.view === current.view &&
      next.edit === current.edit;
    if (!same) {
      store.set(next);
    }
  };
  return {
    def,
    capabilities,
    getQuery: () => store.get().query,
    getView: () => store.get().view,
    getHistoryWrite: () => store.get().historyWrite,
    getEdit: () => store.get().edit,
    setEdit: (edit) => {
      if (edit !== store.get().edit) {
        change({ edit, historyWrite: "push" });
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
        change({ query: next, historyWrite: resolveHistoryWrite(action) });
      }
    },
    setView: (view, historyWrite = "push") => {
      const current = store.get();
      if (!current.edit && view !== current.view) {
        change({ view, historyWrite });
      }
    },
    replace: (
      next,
      view = store.get().view,
      historyWrite = "replace",
      edit = store.get().edit,
    ) => {
      change({
        query: reuseQuery(
          store.get().query,
          normalizeQuery(def, capabilities, next),
        ),
        view,
        historyWrite,
        edit,
      });
    },
  };
}
