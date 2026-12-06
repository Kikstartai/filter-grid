import type { DataSource, GroupHeader } from "./data-source.ts";
import type { Listener } from "./store.ts";
import {
  getField,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
  type SortDirection,
} from "./grid-def.ts";
import {
  TEXT_MAX_LENGTH,
  type Filter,
  type QueryState,
} from "./query-state.ts";
import { createAbortable, isAbort, type LoadStatus } from "./load.ts";
import { resolveFilterType, resolveGroupOp } from "./operators.ts";
import { toProblem, type Problem } from "./problems.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore, type RowStore } from "./row-store.ts";
import { createStore } from "./store.ts";

export const GROUP_PAGE_SIZE = 50;
export const GROUP_LIMIT = 200;
export const BLANK_GROUP = "_empty";

export interface GroupNode {
  key: string;
  path: string[];
  header: GroupHeader;
  averages: Record<string, number | null> | null;
  children: GroupNode[] | null;
  expanded: boolean;
  rows: GridRow[];
  hasNext: boolean;
  status: LoadStatus;
  error: Problem | null;
}

export interface GroupStoreState {
  status: LoadStatus;
  error: Problem | null;
  loaded: boolean;
  truncated: boolean;
  groups: GroupNode[];
}

export interface GroupStore {
  getState: () => GroupStoreState;
  subscribe: (listener: Listener) => () => void;
  toggle: (key: string) => void;
  loadMore: (key: string) => void;
}

export function getAverage(sum: number, rows: number): number | null {
  return rows > 0 ? sum / rows : null;
}

export function listAverages(
  sums: Record<string, number> | null,
  rows: number,
): Record<string, number | null> | null {
  if (!sums) {
    return null;
  }
  return Object.fromEntries(
    Object.entries(sums).map(([key, sum]) => [key, getAverage(sum, rows)]),
  );
}

// One level keeps the bare value; two levels key every header by its whole path, so a value can never read as a path.
export function toGroupKey(path: string[], levels: number): string {
  return levels === 1 ? path[0] : JSON.stringify(path);
}

export function getGroupQuery(
  def: BaseGridDef,
  query: QueryState,
  path: string[],
): QueryState {
  const levels = query.group.flatMap((key, at) => {
    const field = getField(def, key);
    return field && at < path.length ? [{ field, value: path[at] }] : [];
  });
  if (levels.length === 0) {
    return query;
  }
  const keys = levels.map((level) => level.field.key);
  return {
    ...query,
    group: [],
    cursor: null,
    filters: [
      ...query.filters.filter((filter) => !keys.includes(filter.field)),
      ...levels.map((level) => toGroupFilter(level.field, level.value)),
    ],
  };
}

export function toGroupFilter(field: BaseFieldDef, value: string): Filter {
  const { key } = field;
  if (value === BLANK_GROUP) {
    return { field: key, op: "blank" };
  }
  return resolveGroupOp(field) === "in"
    ? { field: key, op: "in", values: [value] }
    : { field: key, op: "eq", value };
}

// An equals filter trims its text and caps its length, so a text it would read as another value heads no group, since its group query could never open on it.
function isGroupText(text: string): boolean {
  return (
    text.length > 0 &&
    text.length <= TEXT_MAX_LENGTH &&
    text === text.trim() &&
    !text.includes("\u0000")
  );
}

export function toGroupValue(
  field: BaseFieldDef | null,
  value: GridValue | undefined,
): string | null {
  if (value === null || value === undefined) {
    return field?.nullable ? BLANK_GROUP : null;
  }
  const text = String(value);
  if (field && resolveFilterType(field) === "text" && !isGroupText(text)) {
    return null;
  }
  return text;
}

export interface GroupKeepKey {
  by: "count" | "value";
  direction: SortDirection;
}

// Past GROUP_LIMIT every source keeps the largest groups, ties by value in its own ascending order, and cuts in the database where it has one; sortGroups then puts the kept ones in display order.
export const GROUP_KEEP_ORDER: GroupKeepKey[] = [
  { by: "count", direction: "desc" },
  { by: "value", direction: "asc" },
];

export function keepGroups(
  groups: GroupHeader[],
  limit: number = GROUP_LIMIT,
): GroupHeader[] {
  return [...groups]
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
    .slice(0, limit);
}

export function sortGroups(
  def: BaseGridDef,
  key: string,
  groups: GroupHeader[],
): GroupHeader[] {
  const options = getField(def, key)?.options;
  if (!options) {
    return [...groups].sort(
      (a, b) => b.count - a.count || a.value.localeCompare(b.value),
    );
  }
  const order = (value: string) => {
    const at = options.findIndex((option) => option.value === value);
    return at < 0 ? options.length : at;
  };
  return [...groups].sort((a, b) => order(a.value) - order(b.value));
}

function closedGroup(
  def: BaseGridDef,
  group: string[],
  header: GroupHeader,
  parent: string[],
): GroupNode {
  const path = [...parent, header.value];
  const nested = group[path.length];
  return {
    key: toGroupKey(path, group.length),
    path,
    header,
    averages: listAverages(header.sums, header.count),
    children:
      nested === undefined
        ? null
        : sortGroups(def, nested, header.children ?? []).map((child) =>
            closedGroup(def, group, child, path),
          ),
    expanded: false,
    rows: [],
    hasNext: false,
    status: "idle",
    error: null,
  };
}

function patchGroups(
  groups: GroupNode[],
  key: string,
  patch: Partial<GroupNode>,
): GroupNode[] {
  return groups.map((group) => {
    if (group.key === key) {
      return { ...group, ...patch };
    }
    if (group.children) {
      return { ...group, children: patchGroups(group.children, key, patch) };
    }
    return group;
  });
}

export function findGroup(groups: GroupNode[], key: string): GroupNode | null {
  for (const group of groups) {
    if (group.key === key) {
      return group;
    }
    const nested = group.children ? findGroup(group.children, key) : null;
    if (nested) {
      return nested;
    }
  }
  return null;
}

const UNANSWERED: Problem = { code: "unindexed_query", params: {} };

export function createGroupStore(
  def: BaseGridDef,
  source: DataSource,
  query: QueryState,
  pageSize: number = GROUP_PAGE_SIZE,
): GroupStore {
  const store = createStore<GroupStoreState>({
    status: "idle",
    error: null,
    loaded: false,
    truncated: false,
    groups: [],
  });
  const rowStores = new Map<string, RowStore>();
  const begin = createAbortable();
  let readers = 0;
  let pending: AbortController | null = null;

  const patchGroup = (key: string, patch: Partial<GroupNode>) => {
    const state = store.get();
    store.set({ ...state, groups: patchGroups(state.groups, key, patch) });
  };

  const load = async () => {
    const controller = begin();
    pending = controller;
    store.set({ ...store.get(), status: "loading", error: null });
    try {
      const result = await source.fetchGroups(query, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      store.set({
        status: "idle",
        error: null,
        loaded: true,
        truncated: result.truncated,
        groups: sortGroups(def, query.group[0] ?? "", result.groups).map(
          (header) => closedGroup(def, query.group, header, []),
        ),
      });
    } catch (error) {
      if (!controller.signal.aborted && !isAbort(error)) {
        store.set({ ...store.get(), status: "error", error: toProblem(error) });
      }
    }
  };

  const openRowStore = (group: GroupNode): RowStore | null => {
    const known = rowStores.get(group.key);
    if (known) {
      return known;
    }
    const groupQuery = getGroupQuery(def, query, group.path);
    const rows = createQueryStore(def, source.capabilities, groupQuery);
    if (rows.getQuery() !== groupQuery) {
      return null;
    }
    const rowStore = createRowStore(rows, source, pageSize);
    rowStores.set(group.key, rowStore);
    rowStore.subscribe(() => {
      const { rows: loaded, hasNext, status, error } = rowStore.getState();
      patchGroup(group.key, { rows: loaded, hasNext, status, error });
    });
    return rowStore;
  };

  return {
    getState: store.get,
    subscribe: (listener) => {
      readers += 1;
      if (readers === 1 && !store.get().loaded) {
        void load();
      }
      const unsubscribe = store.subscribe(listener);
      return () => {
        unsubscribe();
        readers -= 1;
        if (readers === 0) {
          pending?.abort();
        }
      };
    },
    toggle: (key) => {
      const group = findGroup(store.get().groups, key);
      if (!group) {
        return;
      }
      if (group.expanded || group.children) {
        patchGroup(key, { expanded: !group.expanded });
        return;
      }
      const rowStore = openRowStore(group);
      if (!rowStore) {
        patchGroup(key, {
          expanded: true,
          status: "error",
          error: UNANSWERED,
        });
        return;
      }
      const { rows, hasNext, status, error } = rowStore.getState();
      patchGroup(key, { expanded: true, rows, hasNext, status, error });
    },
    loadMore: (key) => rowStores.get(key)?.loadMore(),
  };
}
