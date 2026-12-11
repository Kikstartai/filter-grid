import type {
  DataSource,
  PageResult,
  SummaryIncludes,
  Summary,
} from "./data-source.ts";
import type { Listener } from "./store.ts";
import { readRowKey, type BaseGridDef, type GridRow } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import {
  createAbortable,
  isAbort,
  sameFilters,
  type LoadStatus,
} from "./load.ts";
import { toProblem, type Problem } from "./problems.ts";
import type { QueryStore } from "./query-store.ts";
import { createStore, subscribeOnDemand } from "./store.ts";

export const DEFAULT_PAGE_SIZE = 500;

export interface RowsState {
  query: QueryState;
  rows: GridRow[];
  status: LoadStatus;
  hasNext: boolean;
  nextCursor: string | null;
  pages: number;
  error: Problem | null;
}

export type RowChange =
  | { type: "patched"; patches: Map<string, Partial<GridRow>> }
  | { type: "reloaded" };

export interface CarriedAsk {
  includes: SummaryIncludes;
  epoch: number;
}

export interface SummaryCarrier {
  ask: (query: QueryState) => CarriedAsk;
  take: (query: QueryState, asked: CarriedAsk, summary: Summary) => void;
}

export interface RowStore {
  getState: () => RowsState;
  subscribe: (listener: Listener) => () => void;
  watch: (listener: Listener) => () => void;
  loadMore: () => void;
  retry: () => void;
  patchRow: (id: string, patch: Partial<GridRow>) => void;
  patchRows: (
    patches: Map<string, Partial<GridRow>>,
    keep?: (row: GridRow) => boolean,
  ) => void;
  removeRow: (id: string) => void;
  removeRows: (ids: string[]) => void;
  insertRow: (index: number, row: GridRow) => void;
  reload: () => void;
  settled: () => Promise<boolean>;
  watchChanges: (listener: (change: RowChange) => void) => () => void;
  carrySummaries: (carrier: SummaryCarrier) => void;
}

export function canLoadMore(state: RowsState): boolean {
  return state.status === "idle" && state.hasNext;
}

export function canRetry(state: RowsState): boolean {
  return state.status === "error" && state.hasNext;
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

function toCursorState(
  nextCursor: string | null,
): Pick<RowsState, "nextCursor" | "hasNext"> {
  return { nextCursor, hasNext: nextCursor !== null };
}

export function createRowStore(
  queryStore: QueryStore,
  source: DataSource,
  pageSize: number,
  initialPage?: PageResult,
): RowStore {
  const def = queryStore.def;
  const initial = initialRowsState(queryStore.getQuery());
  const store = createStore<RowsState>(
    initialPage
      ? {
          ...initial,
          rows: initialPage.rows,
          ...toCursorState(initialPage.nextCursor),
          pages: 1,
        }
      : initial,
  );
  const begin = createAbortable();
  const insertedIds = new Set<string>();
  let following = false;
  let stale = !initialPage;
  let carrier: SummaryCarrier | null = null;

  const set = (patch: Partial<RowsState>) =>
    store.set({ ...store.get(), ...patch });

  let kept: Pick<RowsState, "rows" | "pages"> = {
    rows: store.get().rows,
    pages: store.get().pages,
  };

  const isSettled = () => !following || store.get().status !== "loading";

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
      const first = base.pages === 0;
      // The summaries that start on the same change set themselves loading in this task, so the first page asks for them a microtask later.
      await Promise.resolve();
      const asked = first && carrier ? carrier.ask(query) : null;
      const page = await source.listRows(
        { ...query, cursor: first ? query.cursor : base.nextCursor },
        pageSize,
        controller.signal,
        asked?.includes ?? {},
      );
      if (controller.signal.aborted) {
        return;
      }
      if (asked) {
        carrier?.take(query, asked, { count: page.count, totals: page.totals });
      }
      const fresh = page.rows.filter(
        (row) => !insertedIds.has(readRowKey(def, row)),
      );
      const state = store.get();
      set({
        rows: state.rows.concat(fresh),
        status: "idle",
        ...toCursorState(page.nextCursor),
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
        ...(refusedFirst ? { ...kept, ...toCursorState(null) } : {}),
      });
    }
  };

  // A refused first page keeps the rows the last answered query showed, so a refusal never blanks the grid.
  const restart = () => {
    if (!following) {
      stale = true;
      return;
    }
    stale = false;
    insertedIds.clear();
    void load(initialRowsState(queryStore.getQuery()));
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

  // A page the server already read for this query is kept, so the first fetch is the next page; a load the last reader left mid-way starts again.
  const start = () => {
    following = true;
    const stopFollowing = queryStore.subscribe(follow);
    if (stale) {
      restart();
    } else {
      follow();
    }
    return () => {
      stopFollowing();
      following = false;
      if (store.get().status === "loading") {
        begin();
        stale = store.get().pages === 0;
        set({ status: "idle" });
      }
    };
  };

  const changes = new Set<(change: RowChange) => void>();
  const announce = (change: RowChange) => {
    for (const listener of changes) {
      listener(change);
    }
  };

  const removeRows = (ids: string[]) => {
    const dropped = new Set(ids);
    for (const id of ids) {
      insertedIds.delete(id);
    }
    const { rows } = store.get();
    const kept = rows.filter((row) => !dropped.has(readRowKey(def, row)));
    if (kept.length < rows.length) {
      set({ rows: kept });
    }
  };

  return {
    getState: store.get,
    subscribe: subscribeOnDemand(store.subscribe, start),
    watch: store.subscribe,
    loadMore: () => {
      const state = store.get();
      if (canLoadMore(state)) {
        void load(state);
      }
    },
    retry: () => {
      const state = store.get();
      if (canRetry(state)) {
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
      announce({ type: "patched", patches });
    },
    removeRow: (id) => removeRows([id]),
    removeRows,
    insertRow: (index, row) => {
      insertedIds.add(readRowKey(def, row));
      const { rows } = store.get();
      set({ rows: [...rows.slice(0, index), row, ...rows.slice(index)] });
    },
    reload: () => {
      announce({ type: "reloaded" });
      restart();
    },
    // Checked a task later, so a row store that a sibling starts in the same commit, or that a query change restarts, counts as loading.
    settled: () =>
      new Promise<boolean>((resolve) => {
        setTimeout(
          () => waitForPage(() => resolve(store.get().status !== "error")),
          0,
        );
      }),
    watchChanges: (listener) => {
      changes.add(listener);
      return () => {
        changes.delete(listener);
      };
    },
    carrySummaries: (given) => {
      carrier = given;
    },
  };
}

export function patchSavedRows(
  def: BaseGridDef,
  source: DataSource,
  rows: RowStore,
  saved: GridRow[],
): void {
  const loaded = rows.getState().query;
  rows.patchRows(
    new Map(saved.map((row) => [readRowKey(def, row), row])),
    (row) => source.matchesRow(loaded, row),
  );
}
