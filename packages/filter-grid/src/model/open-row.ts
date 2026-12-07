import type { DataSource } from "./data-source.ts";
import {
  getField,
  readRowKey,
  resolveKeyField,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { createAbortable, isAbort } from "./load.ts";
import { normalizeMoveKey } from "./move-check.ts";
import { toProblem, type Problem } from "./problems.ts";
import type { QueryStore } from "./query-store.ts";
import type { RowStore } from "./row-store.ts";
import { createStore, subscribeOnDemand, type Listener } from "./store.ts";

export type OpenRowStatus =
  | "closed"
  | "loading"
  | "shown"
  | "missing"
  | "failed";

export interface OpenRowState {
  key: string | null;
  row: GridRow | null;
  status: OpenRowStatus;
  matches: boolean;
  problem: Problem | null;
}

export interface OpenRowStore {
  getState: () => OpenRowState;
  subscribe: (listener: Listener) => () => void;
  patch: (saved: GridRow[]) => void;
  refresh: () => void;
}

interface Fetched {
  key: string;
  row: GridRow | null;
  problem: Problem | null;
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
  problem: null,
};

// A grid whose key cannot be moved still opens rows, so its keys are compared as they are spelled.
export function normalizeOpenRowKey(def: BaseGridDef, key: string): string {
  const type = getField(def, resolveKeyField(def))?.type;
  if (type !== "id" && type !== "integer" && type !== "text") {
    return key;
  }
  return normalizeMoveKey(def, key);
}

function isSameOpenRow(a: OpenRowState, b: OpenRowState): boolean {
  return (
    a.key === b.key &&
    a.row === b.row &&
    a.status === b.status &&
    a.matches === b.matches &&
    a.problem === b.problem
  );
}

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
  const keyOf = (row: GridRow) =>
    normalizeOpenRowKey(def, readRowKey(def, row));
  const findLoaded = (key: string): GridRow | null =>
    rows.getState().rows.find((row) => keyOf(row) === key) ?? null;
  const show = (key: string, row: GridRow): OpenRowState => ({
    key,
    row,
    status: "shown",
    matches: source.matchesRow(query.getQuery(), row),
    problem: null,
  });
  const stopAsking = () => {
    asking = null;
    begin();
  };
  const ask = (key: string) => {
    asking = key;
    const controller = begin();
    source.fetchRow(key, controller.signal).then(
      (row) => {
        if (asking === key) {
          asking = null;
          fetched = { key, row, problem: null };
          update();
        }
      },
      (error: unknown) => {
        if (!isAbort(error) && asking === key) {
          asking = null;
          fetched = { key, row: null, problem: toProblem(error) };
          update();
        }
      },
    );
  };
  const resolveFetched = (key: string, found: Fetched): OpenRowState => {
    if (found.row) {
      return show(key, found.row);
    }
    if (found.problem) {
      return { ...CLOSED, key, status: "failed", problem: found.problem };
    }
    return { ...CLOSED, key, status: "missing" };
  };
  const compute = (): OpenRowState => {
    const key = query.getOpenRow();
    if (key === null) {
      return CLOSED;
    }
    const loaded = findLoaded(key);
    if (loaded) {
      if (asking !== null) {
        stopAsking();
      }
      held = { key, row: loaded, loaded: true };
      // The rows a layout no longer follows keep the query they were read for, so a row among them is tested against the query now.
      return rows.getState().query === query.getQuery()
        ? { ...CLOSED, key, row: loaded, status: "shown", matches: true }
        : show(key, loaded);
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
      return resolveFetched(key, fetched);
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
      stopAsking();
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
        stopAsking();
        stopQuery();
        stopRows();
      };
    }),
    patch: (saved) => {
      const byKey = new Map(saved.map((row) => [keyOf(row), row]));
      const heldRow = held ? byKey.get(held.key) : undefined;
      if (held && heldRow) {
        held = { ...held, row: heldRow };
      }
      const fetchedRow = fetched ? byKey.get(fetched.key) : undefined;
      if (fetched && fetchedRow) {
        fetched = { ...fetched, row: fetchedRow, problem: null };
      }
      update();
    },
    refresh: () => {
      fetched = null;
      if (held) {
        held = { ...held, loaded: false };
      }
      stopAsking();
      update();
    },
  };
}
