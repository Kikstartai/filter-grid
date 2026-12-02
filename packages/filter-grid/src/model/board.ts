import type { CountResult, DataSource } from "./data-source.ts";
import type { Listener } from "./store.ts";
import {
  getLaneField,
  readRowKey,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { listFieldFilters, type QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import { listKeptValues } from "./filter-values.ts";
import { isCombineOr } from "./capabilities.ts";
import { listFixedValues } from "./operators.ts";
import { createQueryResource, type QueryResource } from "./query-resource.ts";
import { createQueryStore } from "./query-store.ts";
import { isManualOrder, listManualOrder, type RowMove } from "./reorder.ts";
import { createRowStore, type RowStore } from "./row-store.ts";
import { SourceError } from "./problems.ts";
import { createStore } from "./store.ts";

export const LANE_PAGE_SIZE = 50;

export interface BoardMove {
  id: string;
  from: string;
  to: string;
  index: number;
  after?: string | null;
  before?: string | null;
}

export interface BoardLaneState {
  rows: GridRow[];
  hasNext: boolean;
  count: CountResult | null;
}

export interface BoardState {
  lanes: Map<string, BoardLaneState>;
  transitions: [string, string][] | null;
}

export interface BoardStore {
  getState: () => BoardState;
  subscribe: (listener: Listener) => () => void;
  loadMore: (lane: string) => void;
  canMove: (from: string, to: string) => boolean;
  reorderable: boolean;
  move: (move: BoardMove) => Promise<GridRow>;
}

interface TransitionLoad {
  value: [string, string][] | null;
  done: Promise<void>;
}

const transitionLoads = new WeakMap<DataSource, TransitionLoad>();

export function listAllTransitions(def: BaseGridDef): [string, string][] {
  const values = (getLaneField(def)?.options ?? []).map(
    (option) => option.value,
  );
  return values.flatMap((from) =>
    values
      .filter((to) => to !== from)
      .map((to): [string, string] => [from, to]),
  );
}

// Without a transitions function every lane may move to every other, as long as the application can move a row at all.
async function fetchTransitions(
  source: DataSource,
  def: BaseGridDef,
  load: TransitionLoad,
): Promise<void> {
  const { features } = source;
  if (!features.changeLane && !features.reorderRow) {
    load.value = [];
    return;
  }
  if (!features.transitions) {
    load.value = listAllTransitions(def);
    return;
  }
  try {
    load.value = await source.fetchTransitions(new AbortController().signal);
  } catch {
    transitionLoads.delete(source);
  }
}

function loadTransitions(source: DataSource, def: BaseGridDef): TransitionLoad {
  const known = transitionLoads.get(source);
  if (known) {
    return known;
  }
  const load: TransitionLoad = { value: null, done: Promise.resolve() };
  transitionLoads.set(source, load);
  load.done = fetchTransitions(source, def, load);
  return load;
}

export function getLaneQueries(
  def: BaseGridDef,
  query: QueryState,
  capabilities: DataSourceCapabilities,
): Map<string, QueryState> | null {
  const field = getLaneField(def);
  if (!field?.options) {
    return null;
  }
  const own = listFieldFilters(query, field.key);
  const others = query.filters.filter((filter) => filter.field !== field.key);
  const statuses = listKeptValues(field, own, listFixedValues(field) ?? []);
  if (isCombineOr(query)) {
    return null;
  }
  const laneQueries = (base: QueryState) =>
    new Map<string, QueryState>(
      statuses.map((status) => [
        status,
        {
          ...base,
          filters: [
            ...others,
            { field: field.key, op: "any_of", values: [status] },
          ],
        },
      ]),
    );
  const answerable = (queries: Map<string, QueryState>) =>
    [...queries.values()].every(capabilities.allows);
  const manual = listManualOrder(def);
  const ordered = manual
    ? laneQueries({ ...query, sort: manual, cursor: null })
    : null;
  if (ordered && answerable(ordered)) {
    return ordered;
  }
  return (
    [query.sort, def.defaultSort]
      .map((sort) => laneQueries({ ...query, sort, cursor: null }))
      .find(answerable) ?? null
  );
}

function sameLanes(
  current: Map<string, BoardLaneState>,
  next: Map<string, BoardLaneState>,
): boolean {
  return [...next].every(([lane, state]) => {
    const known = current.get(lane);
    return (
      known?.rows === state.rows &&
      known.hasNext === state.hasNext &&
      known.count === state.count
    );
  });
}

export function createBoardStore(
  def: BaseGridDef,
  source: DataSource,
  laneQueries: Map<string, QueryState>,
  transitions: [string, string][] | null = null,
): BoardStore {
  const rowStores = new Map<string, RowStore>();
  const counts = new Map<string, QueryResource<CountResult | null>>();
  for (const [lane, query] of laneQueries) {
    const laneStore = createQueryStore(
      def,
      source.capabilities,
      query,
      "board",
    );
    rowStores.set(lane, createRowStore(laneStore, source, LANE_PAGE_SIZE));
    if (source.features.count) {
      counts.set(
        lane,
        createQueryResource<CountResult | null>(
          laneStore,
          (current, signal) => source.fetchCount(current, false, signal),
          { initial: null, keepResult: true },
        ),
      );
    }
  }
  const readLanes = () =>
    new Map<string, BoardLaneState>(
      [...rowStores].map(([lane, rowStore]) => {
        const { rows, hasNext } = rowStore.getState();
        const count = counts.get(lane)?.getState().result ?? null;
        return [lane, { rows, hasNext, count }];
      }),
    );
  const recount = (lanes: string[]) => {
    if (!started) {
      return;
    }
    for (const lane of new Set(lanes)) {
      counts.get(lane)?.reload();
    }
  };
  const store = createStore<BoardState>({
    lanes: readLanes(),
    transitions: transitions ?? transitionLoads.get(source)?.value ?? null,
  });
  let started = false;
  const [first] = laneQueries.values();
  const reorderable =
    source.features.reorderRow &&
    first !== undefined &&
    isManualOrder(def, first);

  const followLanes = () => {
    const lanes = readLanes();
    if (!sameLanes(store.get().lanes, lanes)) {
      store.set({ ...store.get(), lanes });
    }
  };

  const followTransitions = async () => {
    const load = loadTransitions(source, def);
    await load.done;
    if (load.value && store.get().transitions !== load.value) {
      store.set({ ...store.get(), transitions: load.value });
    }
  };

  return {
    getState: store.get,
    subscribe: (listener) => {
      if (!started) {
        started = true;
        rowStores.forEach((rowStore) => rowStore.subscribe(followLanes));
        counts.forEach((count) => count.subscribe(followLanes));
        if (!transitions) {
          void followTransitions();
        }
      }
      return store.subscribe(listener);
    },
    loadMore: (lane) => rowStores.get(lane)?.loadMore(),
    canMove: (from, to) =>
      (store.get().transitions ?? []).some(
        ([start, end]) => start === from && end === to,
      ),
    reorderable,
    move: async ({ id, from, to, index, after = null, before = null }) => {
      const ordered = reorderable && (after !== null || before !== null);
      let updated: GridRow;
      try {
        updated = ordered
          ? await moveInOrder(source, def, {
              id,
              index,
              after,
              before,
              lane: from === to ? undefined : to,
            })
          : await source.changeLane(id, to);
      } catch (error) {
        // An ordered move can land its lane and then fail its place, or fail because the lane changed under it, so both lanes are read again rather than trusted.
        if (ordered) {
          rowStores.get(from)?.reload();
          rowStores.get(to)?.reload();
          recount([from, to]);
        }
        throw error;
      }
      rowStores.get(from)?.removeRow(id);
      rowStores.get(to)?.insertRow(index, updated);
      if (from !== to) {
        recount([from, to]);
      }
      return updated;
    },
  };
}

async function moveInOrder(
  source: DataSource,
  def: BaseGridDef,
  move: RowMove,
): Promise<GridRow> {
  const changed = await source.reorderRow(move);
  const moved = changed.find((row) => readRowKey(def, row) === move.id);
  if (!moved) {
    throw new SourceError("unknown_row", { id: move.id });
  }
  return moved;
}
