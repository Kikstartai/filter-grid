import type { CountResult, DataSource, LaneCount } from "./data-source.ts";
import type { Listener } from "./store.ts";
import {
  getLaneField,
  readRowKey,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { listFieldFilters, type QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import { listKeptValues } from "./match-row.ts";
import { isCombineOr } from "./capabilities.ts";
import { listFixedValues } from "./operators.ts";
import { createQueryResource, type QueryResource } from "./query-resource.ts";
import { createQueryStore, type QueryStore } from "./query-store.ts";
import { isManualOrder, listManualOrder } from "./reorder.ts";
import { listLaneWrites, planRowMove } from "./row-move.ts";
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
            { field: field.key, op: "in", values: [status] },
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

function readLaneCount(
  counted: LaneCount[] | null,
  lane: string,
): CountResult | null {
  const found = counted?.find((item) => item.lane === lane);
  return found ? { count: found.count, capped: found.capped } : null;
}

// One count grouped by the lane field answers every lane, so the board asks once per change however many lanes it shows.
function createLaneCounts(
  def: BaseGridDef,
  source: DataSource,
  laneStore: QueryStore | undefined,
  lanes: string[],
): QueryResource<LaneCount[] | null> | null {
  const field = def.laneField;
  if (!source.features.laneCounts || !laneStore || field === undefined) {
    return null;
  }
  return createQueryResource<LaneCount[] | null>(
    laneStore,
    (query, signal) =>
      source.fetchLaneCounts(
        {
          ...query,
          filters: query.filters.filter((filter) => filter.field !== field),
        },
        lanes,
        signal,
      ),
    { initial: null, keepResult: true },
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
      known.count?.count === state.count?.count &&
      known.count?.capped === state.count?.capped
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
  const laneStores = [...laneQueries].map(([lane, query]) => {
    const laneStore = createQueryStore(
      def,
      source.capabilities,
      query,
      "board",
    );
    rowStores.set(lane, createRowStore(laneStore, source, LANE_PAGE_SIZE));
    return laneStore;
  });
  const counts = createLaneCounts(def, source, laneStores[0], [
    ...laneQueries.keys(),
  ]);
  const readLanes = () => {
    const counted = counts?.getState().result ?? null;
    return new Map<string, BoardLaneState>(
      [...rowStores].map(([lane, rowStore]) => {
        const { rows, hasNext } = rowStore.getState();
        return [lane, { rows, hasNext, count: readLaneCount(counted, lane) }];
      }),
    );
  };
  const recount = () => {
    if (started) {
      counts?.reload();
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
        counts?.subscribe(followLanes);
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
      const row = rowStores
        .get(from)
        ?.getState()
        .rows.find((item) => readRowKey(def, item) === id);
      const target = rowStores.get(to);
      if (!row || !target) {
        throw new SourceError("unknown_row", { id });
      }
      let changed: GridRow[];
      try {
        changed = ordered
          ? await source.reorderRow(
              await planRowMove(
                def,
                source,
                target.getState(),
                {
                  id,
                  index,
                  after,
                  before,
                  lane: from === to ? undefined : to,
                },
                [row],
              ),
            )
          : await source.changeLane(listLaneWrites(def, row, to));
      } catch (error) {
        // A refused move may mean the ranks or lanes the browser holds are stale, so both lanes are read again rather than trusted.
        if (
          ordered ||
          (error instanceof SourceError && error.code === "move_conflict")
        ) {
          rowStores.get(from)?.reload();
          target.reload();
          recount();
        }
        throw error;
      }
      const updated = changed.find((item) => readRowKey(def, item) === id);
      if (!updated) {
        throw new SourceError("unknown_row", { id });
      }
      // The window a spread rewrote keeps its new ranks in the browser, or the next move would expect the old ones and be refused.
      const patches = new Map(
        changed
          .filter((item) => item !== updated)
          .map((item) => [readRowKey(def, item), item]),
      );
      rowStores.forEach((rowStore) => rowStore.patchRows(patches));
      rowStores.get(from)?.removeRow(id);
      target.insertRow(index, updated);
      if (from !== to) {
        recount();
      }
      return updated;
    },
  };
}
