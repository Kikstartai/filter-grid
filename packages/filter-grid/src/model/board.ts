import type { DataSource, LaneAnswer } from "./data-source.ts";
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
import { createQueryStore } from "./query-store.ts";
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
import { VIEW_TYPES, type GridViewType } from "./view-types.ts";

export const LANE_PAGE_SIZE = 50;

const NO_ROWS: GridRow[] = [];

const NO_TRANSITIONS: [string, string][] = [];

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

const knownTransitions = new WeakMap<DataSource, [string, string][]>();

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

// Without moves no lane may move; otherwise the transitions come with the first lanes read, every lane to every other when the application answers none.
function resolveTransitions(source: DataSource): [string, string][] | null {
  const { features } = source;
  if (!features.moveRow) {
    return [];
  }
  return knownTransitions.get(source) ?? null;
}

interface LaneQueries {
  queries: Map<string, QueryState>;
  manual: boolean;
}

// A board reads every lane's first rows in one request, so without a getLanes function it is unavailable rather than one request per lane.
function resolveLaneQueries(
  def: BaseGridDef,
  query: QueryState,
  source: Pick<DataSource, "capabilities" | "features">,
): LaneQueries | null {
  const field = getLaneField(def);
  if (!field?.options || !source.features.getLanes) {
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

export function isBoardOrderFixed(
  def: BaseGridDef,
  query: QueryState,
  source: Pick<DataSource, "capabilities" | "features">,
): boolean {
  return resolveLaneQueries(def, query, source)?.manual === true;
}

// Lanes read in the def's manual order take no other sort, so the Sort button would do nothing there.
export function isSortOffered(
  def: BaseGridDef,
  query: QueryState,
  source: Pick<DataSource, "capabilities" | "features">,
  viewType: GridViewType,
): boolean {
  return (
    VIEW_TYPES[viewType].reads === "rows" ||
    !isBoardOrderFixed(def, query, source)
  );
}

type LaneCount = Pick<LaneAnswer, "lane" | "count">;

function listLaneCounts(answers: LaneAnswer[]): LaneCount[] {
  return answers.map(({ lane, count }) => ({ lane, count }));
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
      createQueryStore(def, source.capabilities, query),
    ]),
  );
  const [firstStore] = laneStores.values();
  const rowStores = new Map<string, RowStore>();
  const unwatch = new Map<string, () => void>();
  const begin = createAbortable();
  const beginRecount = createAbortable();
  let counted: LaneCount[] | null = null;
  let countsStale = false;
  const queue = createMoveQueue();
  let problem: Problem | null = null;
  let reading: string[] | null = null;
  let readingCounts = false;
  const readLanes = () => {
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
  // One request reads the first page of the lanes asked for and of every lane not read yet, with every lane's count when asked; each lane then pages on through its own row store.
  const loadLanes = async (asked: string[], counts = false) => {
    if (!firstStore) {
      return;
    }
    const asking = lanes.filter(
      (lane) => asked.includes(lane) || !rowStores.has(lane),
    );
    const askTransitions =
      transitions === null && resolveTransitions(source) === null;
    const controller = begin();
    const counting = counts ? beginRecount() : null;
    reading = asking;
    readingCounts = counts;
    try {
      const answered = await source.getLanes(
        withoutLaneFilter(def, firstStore.getQuery()),
        asking,
        LANE_PAGE_SIZE,
        { includeCounts: counts, includeTransitions: askTransitions },
        controller.signal,
      );
      if (controller.signal.aborted) {
        return;
      }
      for (const page of answered.lanes) {
        const laneStore = laneStores.get(page.lane);
        if (laneStore && asking.includes(page.lane)) {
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
      if (counting && !counting.signal.aborted) {
        counted = listLaneCounts(answered.lanes);
        countsStale = false;
      }
      if (askTransitions) {
        knownTransitions.set(
          source,
          answered.transitions ?? listAllTransitions(def),
        );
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
  const recount = async () => {
    if (!started || !firstStore) {
      return;
    }
    const controller = beginRecount();
    countsStale = true;
    try {
      const answered = await source.getLanes(
        withoutLaneFilter(def, firstStore.getQuery()),
        lanes,
        0,
        { includeCounts: true },
        controller.signal,
      );
      if (controller.signal.aborted || !started) {
        return;
      }
      counted = listLaneCounts(answered.lanes);
      countsStale = false;
      followLanes();
    } catch {
      return;
    }
  };
  const store = createStore<BoardState>({
    lanes: readLanes(),
    transitions: transitions ?? resolveTransitions(source),
    problem: null,
  });
  let started = false;
  let loaded = false;
  const [first] = laneQueries.values();
  const reorderable =
    source.features.moveRow && first !== undefined && isManualOrder(def, first);

  const followLanes = () => {
    const next = readLanes();
    const known =
      transitions ??
      resolveTransitions(source) ??
      (problem === null ? null : NO_TRANSITIONS);
    if (
      !sameLanes(store.get().lanes, next) ||
      store.get().problem !== problem ||
      store.get().transitions !== known
    ) {
      store.set({ lanes: next, problem, transitions: known });
    }
  };

  // The lanes and their counts are read once while the board is read, and again only when the last reader left a read or a recount mid-way.
  const start = () => {
    started = true;
    if (!loaded || reading) {
      loaded = true;
      void loadLanes(lanes, true);
    } else if (countsStale) {
      void recount();
    }
    return () => {
      started = false;
      beginRecount();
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
      if (started) {
        void loadLanes(lanes, true);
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
    const lane = from === to ? undefined : to;
    let changed: GridRow[];
    try {
      const writes = ordered
        ? await planRowMove(
            def,
            source,
            target.getState(),
            { id, index, after, before, lane },
            [row],
          )
        : listLaneWrites(def, row, to);
      changed = await source.moveRow({
        key: id,
        ...(lane === undefined ? {} : { lane }),
        after,
        before,
        writes,
      });
    } catch (error) {
      if (isStaleAfterRefusal(ordered, error)) {
        void loadLanes([from, to]);
        void recount();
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
      void loadLanes(
        [...(reading ?? []), from, to],
        reading !== null && readingCounts,
      );
    }
    if (from !== to) {
      void recount();
    }
    return updated;
  }
}
