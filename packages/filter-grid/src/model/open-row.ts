import type { DataSource } from "./data-source.ts";
import type { GridRow } from "./grid-def.ts";
import { createAbortable, isAbort } from "./load.ts";
import { normalizeMoveKey, readMoveRowKey } from "./move-check.ts";
import type { QueryStore } from "./query-store.ts";
import type { RowStore } from "./row-store.ts";
import { createStore, subscribeOnDemand, type Listener } from "./store.ts";

export type OpenRowStatus = "closed" | "loading" | "shown" | "missing";

export interface OpenRowState {
  key: string | null;
  row: GridRow | null;
  status: OpenRowStatus;
  matches: boolean;
}

export interface OpenRowStore {
  getState: () => OpenRowState;
  subscribe: (listener: Listener) => () => void;
}

interface Fetched {
  key: string;
  row: GridRow | null;
}

interface Held {
  key: string;
  row: GridRow;
  loaded: boolean;
}

const CLOSED: OpenRowState = {
  key: null,
  row: null,
  status: "closed",
  matches: false,
};

function isSameOpenRow(a: OpenRowState, b: OpenRowState): boolean {
  return (
    a.key === b.key &&
    a.row === b.row &&
    a.status === b.status &&
    a.matches === b.matches
  );
}

// The open row comes from the loaded rows when it is among them, and otherwise from one read by key, asked again only when a row that was loaded leaves them.
export function createOpenRowStore(
  query: QueryStore,
  rows: RowStore,
  source: DataSource,
): OpenRowStore {
  const def = query.def;
  const begin = createAbortable();
  let held: Held | null = null;
  let fetched: Fetched | null = null;
  let asking: string | null = null;
  let live = false;
  const findLoaded = (key: string): GridRow | null => {
    const wanted = normalizeMoveKey(def, key);
    return (
      rows.getState().rows.find((row) => readMoveRowKey(def, row) === wanted) ??
      null
    );
  };
  const show = (key: string, row: GridRow): OpenRowState => ({
    key,
    row,
    status: "shown",
    matches: source.matchesRow(query.getQuery(), row),
  });
  const ask = (key: string) => {
    asking = key;
    const controller = begin();
    source.fetchRow(key, controller.signal).then(
      (row) => {
        if (asking === key) {
          asking = null;
          fetched = { key, row };
          update();
        }
      },
      (error: unknown) => {
        if (!isAbort(error) && asking === key) {
          asking = null;
          fetched = { key, row: null };
          update();
        }
      },
    );
  };
  const compute = (): OpenRowState => {
    const key = query.getOpenRow();
    if (key === null) {
      return CLOSED;
    }
    const loaded = findLoaded(key);
    if (loaded) {
      held = { key, row: loaded, loaded: true };
      return { key, row: loaded, status: "shown", matches: true };
    }
    const kept = held?.key === key ? held : null;
    if (rows.getState().status === "loading") {
      return kept ? show(key, kept.row) : { ...CLOSED, key, status: "loading" };
    }
    if (kept?.loaded) {
      held = { ...kept, loaded: false };
      fetched = null;
    }
    if (fetched?.key === key) {
      return fetched.row
        ? show(key, fetched.row)
        : { ...CLOSED, key, status: "missing" };
    }
    if (!source.features.row) {
      return kept ? show(key, kept.row) : { ...CLOSED, key, status: "missing" };
    }
    if (live && asking !== key) {
      ask(key);
    }
    return kept ? show(key, kept.row) : { ...CLOSED, key, status: "loading" };
  };
  const store = createStore<OpenRowState>(compute());
  const update = () => {
    const next = compute();
    if (next.key === null) {
      asking = null;
      begin();
    }
    if (!isSameOpenRow(next, store.get())) {
      store.set(next);
    }
  };
  return {
    // Unwatched, it is worked out when read, so a server render sees the rows the store holds by then.
    getState: () => {
      if (!live) {
        update();
      }
      return store.get();
    },
    subscribe: subscribeOnDemand(store.subscribe, () => {
      live = true;
      const stopQuery = query.subscribe(update);
      const stopRows = rows.watch(update);
      update();
      return () => {
        live = false;
        asking = null;
        begin();
        stopQuery();
        stopRows();
      };
    }),
  };
}
