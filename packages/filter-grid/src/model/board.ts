import type { DataSource, LaneCount } from "./data-source.ts";
import type { Listener } from "./store.ts";
import {
  getLaneField,
  readRowKey,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { listFieldFilters, type QueryState } from "./query-state.ts";
import { isTransitionAllowed } from "./edits.ts";
import { createAbortable } from "./load.ts";
import { listKeptValues } from "./match-row.ts";
import { isCombineOr } from "./capabilities.ts";
import { listFixedValues } from "./operators.ts";
import { createQueryResource, type QueryResource } from "./query-resource.ts";
import { createQueryStore, type QueryStore } from "./query-store.ts";
import { isManualOrder, listManualOrder } from "./reorder.ts";
import {
  createMoveQueue,
  isMoveCursorStale,
  isStaleAfterRefusal,
  listLaneWrites,
  planRowMove,
} from "./row-move.ts";
import { createRowStore, type RowStore } from "./row-store.ts";
import { SourceError, toProblem, type Problem } from "./problems.ts";
import { createStore, subscribeOnDemand } from "./store.ts";
import { toWireKey } from "./wire-value.ts";

export const LANE_PAGE_SIZE = 50;

const NO_ROWS: GridRow[] = [];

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
  count: number | null;
}

export interface BoardState {
  lanes: Map<string, BoardLaneState>;
  transitions: [string, string][] | null;
  problem: Problem | null;
}

export interface BoardStore {
  getState: () => BoardState;
  subscribe: (listener: Listener) => () => void;
  watch: (listener: Listener) => () => void;
  loadMore: (lane: string) => void;
  canMove: (from: string, to: string) => boolean;
  reorderable: boolean;
  move: (move: BoardMove) => Promise<GridRow>;
  reload: () => void;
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

interface LaneQueries {
  queries: Map<string, QueryState>;
  manual: boolean;
}

// A board reads every lane's first rows in one request, so without a laneRows function it is unavailable rather than one request per lane.
function resolveLaneQueries(
  def: BaseGridDef,
  query: QueryState,
  source: Pick<DataSource, "capabilities" | "features">,
): LaneQueries | null {
  const field = getLaneField(def);
  if (!field?.options || !source.features.laneRows) {
    return null;
  }
  const { capabilities } = source;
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
    return { queries: ordered, manual: true };
  }
  const sorted = [query.sort, def.defaultSort]
    .map((sort) => laneQueries({ ...query, sort, cursor: null }))
    .find(answerable);
  return sorted ? { queries: sorted, manual: false } : null;
}

export function getLaneQueries(
  def: BaseGridDef,
  query: QueryState,
  source: Pick<DataSource, "capabilities" | "features">,
): Map<string, QueryState> | null {
  return resolveLaneQueries(def, query, source)?.queries ?? null;
}

// The board reads its lanes in the def's manual order whenever it can, and then the query's sort has no effect on it.
export function isBoardOrderFixed(
  def: BaseGridDef,
  query: QueryState,
  source: Pick<DataSource, "capabilities" | "features">,
): boolean {
  return resolveLaneQueries(def, query, source)?.manual === true;
}

function readLaneCount(
  counted: LaneCount[] | null,
  lane: string,
): number | null {
  return counted?.find((item) => item.lane === lane)?.count ?? null;
}

// An application's own lane functions are handed the board's query without any lane's filter, since each answers every lane.
function withoutLaneFilter(def: BaseGridDef, query: QueryState): QueryState {
  return {
    ...query,
    filters: query.filters.filter((filter) => filter.field !== def.laneField),
  };
}

// One count grouped by the lane field answers every lane, so the board asks once per change however many lanes it shows.
function createLaneCounts(
  def: BaseGridDef,
  source: DataSource,
  laneStore: QueryStore | undefined,
  lanes: string[],
): QueryResource<LaneCount[] | null> | null {
  if (!source.features.laneCounts || !laneStore) {
    return null;
  }
  return createQueryResource<LaneCount[] | null>(
    laneStore,
    (query, signal) =>
      source.fetchLaneCounts(withoutLaneFilter(def, query), lanes, signal),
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
  const lanes = [...laneQueries.keys()];
  const laneStores = new Map(
    [...laneQueries].map(([lane, query]) => [
      lane,
      createQueryStore(def, source.capabilities, query, "board"),
    ]),
  );
  const [firstStore] = laneStores.values();
  const rowStores = new Map<string, RowStore>();
  const unwatch = new Map<string, () => void>();
  const begin = createAbortable();
  const counts = createLaneCounts(def, source, firstStore, lanes);
  const queue = createMoveQueue();
  let problem: Problem | null = null;
  let reading: string[] | null = null;
  const readLanes = () => {
    const counted = counts?.getState().result ?? null;
    return new Map<string, BoardLaneState>(
      lanes.map((lane) => {
        const held = rowStores.get(lane)?.getState();
        return [
          lane,
          {
            rows: held?.rows ?? NO_ROWS,
            hasNext: held?.hasNext ?? problem === null,
            count: readLaneCount(counted, lane),
          },
        ];
      }),
    );
  };
  // One request reads the first page of the lanes asked for and of every lane not read yet; each lane then pages on through its own row store.
  const loadLanes = async (asked: string[]) => {
    if (!firstStore) {
      return;
    }
    const wanted = lanes.filter(
      (lane) => asked.includes(lane) || !rowStores.has(lane),
    );
    const controller = begin();
    reading = wanted;
    try {
      const pages = await source.fetchLaneRows(
        withoutLaneFilter(def, firstStore.getQuery()),
        wanted,
        LANE_PAGE_SIZE,
        controller.signal,
      );
      if (controller.signal.aborted) {
        return;
      }
      for (const page of pages) {
        const laneStore = laneStores.get(page.lane);
        if (laneStore) {
          const rowStore = createRowStore(
            laneStore,
            source,
            LANE_PAGE_SIZE,
            page,
          );
          unwatch.get(page.lane)?.();
          rowStores.set(page.lane, rowStore);
          unwatch.set(page.lane, rowStore.watch(followLanes));
        }
      }
      problem = null;
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      problem = toProblem(error);
    } finally {
      if (!controller.signal.aborted) {
        reading = null;
      }
    }
    followLanes();
  };
  const recount = () => {
    if (started) {
      counts?.reload();
    }
  };
  const store = createStore<BoardState>({
    lanes: readLanes(),
    transitions: transitions ?? transitionLoads.get(source)?.value ?? null,
    problem: null,
  });
  let started = false;
  let loaded = false;
  const [first] = laneQueries.values();
  const reorderable =
    source.features.reorderRow &&
    first !== undefined &&
    isManualOrder(def, first);

  const followLanes = () => {
    const next = readLanes();
    if (
      !sameLanes(store.get().lanes, next) ||
      store.get().problem !== problem
    ) {
      store.set({ ...store.get(), lanes: next, problem });
    }
  };

  const followTransitions = async () => {
    const load = loadTransitions(source, def);
    await load.done;
    if (load.value && store.get().transitions !== load.value) {
      store.set({ ...store.get(), transitions: load.value });
    }
  };

  // The lanes are read once while the board is read, and again only when the last reader left a read mid-way.
  const start = () => {
    started = true;
    if (!loaded || reading) {
      loaded = true;
      void loadLanes(lanes);
    }
    const stopCounts = counts?.subscribe(followLanes);
    if (!transitions) {
      void followTransitions();
    }
    return () => {
      started = false;
      stopCounts?.();
      if (reading) {
        begin();
      }
    };
  };

  return {
    getState: store.get,
    subscribe: subscribeOnDemand(store.subscribe, start),
    watch: store.subscribe,
    loadMore: (lane) => rowStores.get(lane)?.loadMore(),
    canMove: (from, to) =>
      isTransitionAllowed(store.get().transitions ?? [], from, to),
    reorderable,
    move: (move) => queue(() => moveNow(move)),
    reload: () => {
      counts?.reload();
      if (started) {
        void loadLanes(lanes);
      } else {
        loaded = false;
      }
    },
  };

  async function moveNow({
    id: given,
    from,
    to,
    index,
    after = null,
    before = null,
  }: BoardMove): Promise<GridRow> {
    const id = toWireKey(def, given);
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
      if (isStaleAfterRefusal(ordered, error)) {
        void loadLanes([from, to]);
        recount();
      }
      throw error;
    }
    const updated = changed.find((item) => readRowKey(def, item) === id);
    if (!updated) {
      throw new SourceError("unknown_row", { id });
    }
    const stale = isMoveCursorStale(def, target.getState(), changed, id);
    // The window a spread rewrote keeps its new ranks in the browser, or the next move would expect the old ones and be refused.
    const patches = new Map(
      changed
        .filter((item) => item !== updated)
        .map((item) => [readRowKey(def, item), item]),
    );
    // A refused move may have swapped in fresh lane stores meanwhile, so the moved row goes to the stores held now, and a lane read still in flight, which may predate this write, is read again.
    rowStores.forEach((rowStore) => {
      rowStore.patchRows(patches);
      rowStore.removeRow(id);
    });
    rowStores.get(to)?.insertRow(index, updated);
    if (reading || stale) {
      void loadLanes([...(reading ?? []), from, to]);
    }
    if (from !== to) {
      recount();
    }
    return updated;
  }
}
