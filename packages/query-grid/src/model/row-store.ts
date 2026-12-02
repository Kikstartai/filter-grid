import type { DataSourceCapabilities } from "./capabilities.ts";
import type { DataSource, PageResult } from "./data-source.ts";
import type { Listener } from "./store.ts";
import { readRowKey, type GridRow } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import {
  createAbortable,
  isAbort,
  sameFilters,
  type LoadStatus,
} from "./load.ts";
import { toProblem, type Problem } from "./problems.ts";
import type { QueryStore } from "./query-store.ts";
import { sortRows } from "./sort-rows.ts";
import { createStore } from "./store.ts";

export interface RowsState {
  query: QueryState;
  rows: GridRow[];
  status: LoadStatus;
  hasNext: boolean;
  capped: boolean;
  pages: number;
  error: Problem | null;
}

export interface RowStore {
  getState: () => RowsState;
  subscribe: (listener: Listener) => () => void;
  watch: (listener: Listener) => () => void;
  loadMore: () => void;
  patchRow: (id: string, patch: Partial<GridRow>) => void;
  removeRow: (id: string) => void;
  insertRow: (index: number, row: GridRow) => void;
  reload: () => void;
  refresh: () => void;
}

function initialRowsState(query: QueryState): RowsState {
  return {
    query,
    rows: [],
    status: "idle",
    hasNext: true,
    capped: false,
    pages: 0,
    error: null,
  };
}

export function areAllSearchMatchesLoaded(
  capabilities: DataSourceCapabilities,
  state: RowsState,
): boolean {
  return (
    !capabilities.searchIsOrdered &&
    state.query.search !== null &&
    state.pages > 0 &&
    state.status === "idle" &&
    !state.capped
  );
}

export function createRowStore(
  queryStore: QueryStore,
  source: DataSource,
  pageSize: number,
): RowStore {
  const def = queryStore.def;
  const sortsSearchLocally = !source.capabilities.searchIsOrdered;
  const store = createStore(initialRowsState(queryStore.getQuery()));
  const begin = createAbortable();
  const insertedIds = new Set<string>();
  let started = false;
  let nextCursor: string | null = null;

  const set = (patch: Partial<RowsState>) =>
    store.set({ ...store.get(), ...patch });

  const load = async (base: RowsState) => {
    const query = base.query;
    const controller = begin();
    store.set({ ...base, status: "loading", error: null });
    try {
      const page = await source.fetchPage(
        { ...query, cursor: nextCursor },
        pageSize,
        controller.signal,
      );
      if (controller.signal.aborted) {
        return;
      }
      nextCursor = page.nextCursor;
      const capped = page.hasNext && page.nextCursor === null;
      const fresh = page.rows.filter(
        (row) => !insertedIds.has(readRowKey(def, row)),
      );
      const sortLocally =
        sortsSearchLocally && query.search !== null && !capped;
      const state = store.get();
      set({
        rows: sortLocally
          ? sortRows(def, fresh, query.sort)
          : state.rows.concat(fresh),
        status: "idle",
        hasNext: page.nextCursor !== null,
        capped,
        pages: state.pages + 1,
      });
    } catch (error) {
      if (!isAbort(error)) {
        set({ status: "error", error: toProblem(error) });
      }
    }
  };

  // The loaded rows stay on screen until as many pages as were loaded arrive again, so a save neither blanks the grid nor moves its scroll.
  const refresh = async () => {
    const { query, pages } = store.get();
    const controller = begin();
    set({ status: "loading", error: null });
    try {
      let rows: GridRow[] = [];
      let page: PageResult | null = null;
      let fetched = 0;
      while (page === null || (fetched < pages && page.nextCursor !== null)) {
        page = await source.fetchPage(
          { ...query, cursor: page === null ? query.cursor : page.nextCursor },
          pageSize,
          controller.signal,
        );
        if (controller.signal.aborted) {
          return;
        }
        rows = rows.concat(page.rows);
        fetched += 1;
      }
      insertedIds.clear();
      nextCursor = page.nextCursor;
      const capped = page.hasNext && page.nextCursor === null;
      const sortLocally =
        sortsSearchLocally && query.search !== null && !capped;
      store.set({
        ...initialRowsState(query),
        rows: sortLocally ? sortRows(def, rows, query.sort) : rows,
        hasNext: page.nextCursor !== null,
        capped,
        pages: fetched,
      });
    } catch (error) {
      if (!isAbort(error)) {
        set({ status: "error", error: toProblem(error) });
      }
    }
  };

  const restart = () => {
    const initial = initialRowsState(queryStore.getQuery());
    insertedIds.clear();
    nextCursor = initial.query.cursor;
    void load(initial);
  };

  const follow = () => {
    const next = queryStore.getQuery();
    const state = store.get();
    if (next === state.query) {
      return;
    }
    const resort =
      areAllSearchMatchesLoaded(source.capabilities, state) &&
      sameFilters(next, state.query);
    if (resort) {
      set({
        query: next,
        rows: sortRows(def, state.rows, next.sort),
      });
      return;
    }
    const sameRows =
      sameFilters(next, state.query) &&
      next.sort === state.query.sort &&
      next.cursor === state.query.cursor;
    if (sameRows) {
      set({ query: next });
      return;
    }
    restart();
  };

  return {
    getState: store.get,
    subscribe: (listener) => {
      if (!started) {
        started = true;
        queryStore.subscribe(follow);
        restart();
      }
      return store.subscribe(listener);
    },
    watch: store.subscribe,
    loadMore: () => {
      const state = store.get();
      if (state.status === "idle" && state.hasNext) {
        void load(state);
      }
    },
    patchRow: (id, patch) => {
      const rows = store.get().rows.slice();
      const index = rows.findIndex((row) => readRowKey(def, row) === id);
      if (index < 0) {
        return;
      }
      rows[index] = { ...rows[index], ...patch } as GridRow;
      set({ rows });
    },
    removeRow: (id) => {
      insertedIds.delete(id);
      const { rows } = store.get();
      if (rows.some((row) => readRowKey(def, row) === id)) {
        set({ rows: rows.filter((row) => readRowKey(def, row) !== id) });
      }
    },
    insertRow: (index, row) => {
      insertedIds.add(readRowKey(def, row));
      const { rows } = store.get();
      set({ rows: [...rows.slice(0, index), row, ...rows.slice(index)] });
    },
    reload: restart,
    refresh: () => {
      void refresh();
    },
  };
}
