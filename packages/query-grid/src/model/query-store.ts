import type { BaseGridDef } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import type {
  DataSourceCapabilities,
  AvailabilityContext,
} from "./capabilities.ts";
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
  subscribe: (listener: () => void) => () => void;
  dispatch: (
    action: QueryAction,
    context: Omit<AvailabilityContext, "capabilities">,
  ) => void;
  setView: (view: GridView) => void;
  replace: (
    query: QueryState,
    view?: GridView,
    historyWrite?: HistoryWrite,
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

interface QueryStoreState {
  query: QueryState;
  view: GridView;
  historyWrite: HistoryWrite;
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
): QueryStore {
  const store = createStore<QueryStoreState>({
    query: normalizeQuery(def, capabilities, initial),
    view: initialView,
    historyWrite: "replace",
  });
  const change = (patch: Partial<QueryStoreState>) =>
    store.set({ ...store.get(), ...patch });
  return {
    def,
    capabilities,
    getQuery: () => store.get().query,
    getView: () => store.get().view,
    getHistoryWrite: () => store.get().historyWrite,
    subscribe: store.subscribe,
    dispatch: (action, context) => {
      const { query } = store.get();
      const next = applyAction(def, query, action, {
        ...context,
        capabilities,
      });
      if (next !== query) {
        change({ query: next, historyWrite: resolveHistoryWrite(action) });
      }
    },
    setView: (view) => {
      if (view !== store.get().view) {
        change({ view, historyWrite: "push" });
      }
    },
    replace: (next, view = store.get().view, historyWrite = "replace") =>
      change({
        query: reuseQuery(
          store.get().query,
          normalizeQuery(def, capabilities, next),
        ),
        view,
        historyWrite,
      }),
  };
}
