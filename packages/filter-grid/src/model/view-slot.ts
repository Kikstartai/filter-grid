import { createBoardStore, getLaneQueries, type BoardStore } from "./board.ts";
import type { DataSource } from "./data-source.ts";
import type { BaseGridDef } from "./grid-def.ts";
import { createGroupStore, type GroupStore } from "./groups.ts";
import type { QueryState } from "./query-state.ts";
import type { QueryStore } from "./query-store.ts";
import { encodeQuery } from "./query-url.ts";
import { createEmitter, type Listener } from "./store.ts";

export interface ViewEntry<T> {
  key: string;
  store: T;
}

export interface ViewSlot<T> {
  read: () => ViewEntry<T> | null;
  subscribe: (listener: Listener) => () => void;
  get: () => T | null;
  watch: (listener: Listener) => () => void;
}

interface ViewPlan<T> {
  key: string;
  create: () => T;
}

type ViewResolver<T> = (query: QueryState) => ViewPlan<T> | null;

export function createViewSlot<T>(
  query: QueryStore,
  resolve: ViewResolver<T>,
): ViewSlot<T> {
  let entry: ViewEntry<T> | null = null;
  let readers = 0;
  let held: T | null = null;
  let stopQuery: (() => void) | null = null;
  const reading = createEmitter();
  const watching = createEmitter();

  const read = (): ViewEntry<T> | null => {
    const plan = resolve(query.getQuery());
    if (!plan) {
      entry = null;
      return null;
    }
    if (entry?.key !== plan.key) {
      entry = { key: plan.key, store: plan.create() };
    }
    return entry;
  };
  const get = () => (readers > 0 ? (read()?.store ?? null) : null);
  const follow = () => {
    const next = get();
    if (next !== held) {
      held = next;
      watching.emit();
    }
  };
  const followQuery = () => {
    const before = entry;
    if (read() !== before) {
      reading.emit();
    }
    follow();
  };

  return {
    read,
    get,
    watch: watching.add,
    subscribe: (listener) => {
      const stop = reading.add(listener);
      readers += 1;
      if (readers === 1) {
        stopQuery = query.subscribe(followQuery);
      }
      follow();
      let left = false;
      return () => {
        if (left) {
          return;
        }
        left = true;
        stop();
        readers -= 1;
        if (readers === 0) {
          stopQuery?.();
          stopQuery = null;
        }
        follow();
      };
    },
  };
}

export function createGroupSlot(
  def: BaseGridDef,
  source: DataSource,
  query: QueryStore,
): ViewSlot<GroupStore> {
  return createViewSlot(query, (state) => {
    if (state.group.length === 0) {
      return null;
    }
    return {
      key: encodeQuery(def, { ...state, cursor: null }).toString(),
      create: () => createGroupStore(def, source, state),
    };
  });
}

export function createBoardSlot(
  def: BaseGridDef,
  source: DataSource,
  query: QueryStore,
  transitions: [string, string][] | null = null,
): ViewSlot<BoardStore> {
  return createViewSlot(query, (state) => {
    const queries = getLaneQueries(def, state, source);
    if (!queries) {
      return null;
    }
    return {
      key: JSON.stringify([...queries.values()]),
      create: () => createBoardStore(def, source, queries, transitions),
    };
  });
}
