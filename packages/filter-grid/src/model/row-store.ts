import type { DataSource } from "./data-source.ts";
import type { Listener } from "./store.ts";
import type { PageResult } from "./data-source.ts";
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
import { createStore } from "./store.ts";

export interface RowsState {
  query: QueryState;
  rows: GridRow[];
  status: LoadStatus;
  hasNext: boolean;
  nextCursor: string | null;
  pages: number;
  error: Problem | null;
}

export interface RowStore {
  getState: () => RowsState;
  subscribe: (listener: Listener) => () => void;
  watch: (listener: Listener) => () => void;
  loadMore: () => void;
  patchRow: (id: string, patch: Partial<GridRow>) => void;
  patchRows: (
    patches: Map<string, Partial<GridRow>>,
    keep?: (row: GridRow) => boolean,
  ) => void;
  removeRow: (id: string) => void;
  insertRow: (index: number, row: GridRow) => void;
  reload: () => void;
  settled: () => Promise<boolean>;
}

function initialRowsState(query: QueryState): RowsState {
  return {
    query,
    rows: [],
    status: "idle",
    hasNext: true,
    nextCursor: null,
    pages: 0,
    error: null,
  };
}

function seededRowsState(query: QueryState, page: PageResult): RowsState {
  return {
    query,
    rows: page.rows,
    status: "idle",
    hasNext: page.nextCursor !== null,
    nextCursor: page.nextCursor,
    pages: 1,
    error: null,
  };
}

export function createRowStore(
  queryStore: QueryStore,
  source: DataSource,
  pageSize: number,
  initialPage?: PageResult,
): RowStore {
  const def = queryStore.def;
  const store = createStore(
    initialPage
      ? seededRowsState(queryStore.getQuery(), initialPage)
      : initialRowsState(queryStore.getQuery()),
  );
  const begin = createAbortable();
  const insertedIds = new Set<string>();
  let started = false;
  let nextCursor: string | null = initialPage?.nextCursor ?? null;

  const set = (patch: Partial<RowsState>) =>
    store.set({ ...store.get(), ...patch });

  let kept: Pick<RowsState, "rows" | "pages"> = {
    rows: initialPage?.rows ?? [],
    pages: initialPage ? 1 : 0,
  };

  const isSettled = () => !started || store.get().status !== "loading";

  const waitForPage = (resolve: () => void) => {
    if (isSettled()) {
      resolve();
      return;
    }
    const stop = store.subscribe(() => {
      if (isSettled()) {
        stop();
        resolve();
      }
    });
  };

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
      const fresh = page.rows.filter(
        (row) => !insertedIds.has(readRowKey(def, row)),
      );
      const state = store.get();
      set({
        rows: state.rows.concat(fresh),
        status: "idle",
        hasNext: page.nextCursor !== null,
        nextCursor: page.nextCursor,
        pages: state.pages + 1,
      });
      kept = { rows: store.get().rows, pages: store.get().pages };
    } catch (error) {
      if (controller.signal.aborted || isAbort(error)) {
        return;
      }
      const refusedFirst = base.pages === 0;
      set({
        status: "error",
        error: toProblem(error),
        ...(refusedFirst ? { ...kept, hasNext: false, nextCursor: null } : {}),
      });
    }
  };

  // A refused first page keeps the rows the last answered query showed, so a refusal never blanks the grid.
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
        // A page the server already read for this query is kept; the first fetch is the next page.
        if (initialPage) {
          follow();
        } else {
          restart();
        }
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
    patchRows: (patches, keep = () => true) => {
      let changed = false;
      const rows = store.get().rows.flatMap((row) => {
        const id = readRowKey(def, row);
        const patch = patches.get(id);
        if (!patch) {
          return [row];
        }
        changed = true;
        const next = { ...row, ...patch } as GridRow;
        if (keep(next)) {
          return [next];
        }
        insertedIds.delete(id);
        return [];
      });
      if (changed) {
        set({ rows });
      }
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
    // Checked a task later, so a row store that a sibling starts in the same commit, or that a query change restarts, counts as loading.
    settled: () =>
      new Promise<boolean>((resolve) => {
        setTimeout(
          () => waitForPage(() => resolve(store.get().status !== "error")),
          0,
        );
      }),
  };
}
