import type { DataSource, GroupHeader, GroupsResult } from "./data-source.ts";
import type { Listener } from "./store.ts";
import {
  getField,
  readRowKey,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";
import { type Filter, type QueryState } from "./query-state.ts";
import { createAbortable, isAbort, type LoadStatus } from "./load.ts";
import { resolveFilterType, resolveGroupOp } from "./operators.ts";
import { toProblem, type Problem } from "./problems.ts";
import { isValidTextValue } from "./query-validate.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore, type RowStore } from "./row-store.ts";
import { createStore } from "./store.ts";
import {
  BLANK_GROUP,
  compareBuckets,
  GROUP_KEEP_ORDER,
  GROUP_LIMIT,
  type GroupsQuery,
} from "./query-object.ts";

export { BLANK_GROUP, GROUP_KEEP_ORDER, GROUP_LIMIT };

export const GROUP_PAGE_SIZE = 50;

export interface GroupNode {
  key: string;
  path: string[];
  header: GroupHeader;
  averages: Record<string, number | null> | null;
  children: GroupNode[] | null;
  truncated: boolean;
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
  reload: () => void;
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
  return text === text.trim() && isValidTextValue(text);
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

export interface GroupBucket {
  value: string;
  raw: GridValue | undefined;
  label: string | null;
  count: number;
  sums: Record<string, number>;
}

// Every source ranks its buckets and cuts them first, as the database does, and only then drops a value that heads no group; sortGroups puts the kept ones in display order.
export function toGroupsResult(
  query: Pick<GroupsQuery, "order" | "limit">,
  field: BaseFieldDef | null,
  buckets: GroupBucket[],
): GroupsResult {
  const ranked = [...buckets].sort(compareBuckets(query.order, field));
  return {
    groups: ranked.slice(0, query.limit).flatMap((bucket) => {
      const value = toGroupValue(field, bucket.raw);
      if (value === null) {
        return [];
      }
      const { label, count, sums } = bucket;
      return [{ value, label, count, sums }];
    }),
    truncated: ranked.length > query.limit,
  };
}

export function sortGroups(
  def: BaseGridDef,
  key: string,
  groups: GroupHeader[],
): GroupHeader[] {
  const field = getField(def, key);
  const options = field?.options;
  if (!options) {
    return [...groups].sort(compareBuckets(GROUP_KEEP_ORDER, field));
  }
  const order = (value: string) => {
    const at = options.findIndex((option) => option.value === value);
    return at < 0 ? options.length : at;
  };
  return [...groups].sort((a, b) => order(a.value) - order(b.value));
}

function closedGroup(
  group: string[],
  header: GroupHeader,
  parent: string[],
): GroupNode {
  const path = [...parent, header.value];
  return {
    key: toGroupKey(path, group.length),
    path,
    header,
    averages: listAverages(header.sums, header.count),
    children: null,
    truncated: false,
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

export type GroupMore = "error" | "loading" | "truncated" | "next";

export type GroupEntry =
  | { type: "group"; key: string; group: GroupNode }
  | { type: "row"; key: string; row: number }
  | { type: "more"; key: string; group: GroupNode; more: GroupMore };

export interface GroupLayout {
  rows: GridRow[];
  entries: GroupEntry[];
  rowEntries: number[];
}

export function resolveGroupMore(group: GroupNode): GroupMore | null {
  if (!group.expanded) {
    return null;
  }
  if (group.error) {
    return "error";
  }
  if (group.status === "loading") {
    return "loading";
  }
  if (group.children) {
    return group.truncated ? "truncated" : null;
  }
  return group.hasNext ? "next" : null;
}

export function toGroupLayout(
  groups: GroupNode[],
  def: { key?: string },
): GroupLayout {
  const rows: GridRow[] = [];
  const entries: GroupEntry[] = [];
  const rowEntries: number[] = [];
  const place = (level: GroupNode[]) => {
    for (const group of level) {
      entries.push({ type: "group", key: `group:${group.key}`, group });
      if (!group.expanded) {
        continue;
      }
      if (group.children) {
        place(group.children);
      } else {
        for (const row of group.rows) {
          rowEntries.push(entries.length);
          entries.push({
            type: "row",
            key: `row:${readRowKey(def, row)}`,
            row: rows.length,
          });
          rows.push(row);
        }
      }
      const more = resolveGroupMore(group);
      if (more) {
        entries.push({ type: "more", key: `more:${group.key}`, group, more });
      }
    }
  };
  place(groups);
  return { rows, entries, rowEntries };
}

const UNANSWERED: Problem = { code: "invalid_query", params: {} };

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
  const stopRowStores: (() => void)[] = [];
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
          (header) => closedGroup(query.group, header, []),
        ),
      });
    } catch (error) {
      if (!controller.signal.aborted && !isAbort(error)) {
        store.set({ ...store.get(), status: "error", error: toProblem(error) });
      }
    }
  };

  const expanding = new Map<string, AbortController>();

  // A parent's children are one request of their own, the next key under the parent's filters, as a server-side row model loads one level at a time.
  const loadChildren = async (group: GroupNode) => {
    const controller = new AbortController();
    expanding.set(group.key, controller);
    patchGroup(group.key, { expanded: true, status: "loading", error: null });
    const childQuery: QueryState = {
      ...getGroupQuery(def, query, group.path),
      group: query.group.slice(group.path.length),
    };
    try {
      const result = await source.fetchGroups(childQuery, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      patchGroup(group.key, {
        status: "idle",
        error: null,
        truncated: result.truncated,
        children: sortGroups(def, childQuery.group[0] ?? "", result.groups).map(
          (header) => closedGroup(query.group, header, group.path),
        ),
      });
    } catch (error) {
      if (!controller.signal.aborted && !isAbort(error)) {
        patchGroup(group.key, { status: "error", error: toProblem(error) });
      }
    } finally {
      if (expanding.get(group.key) === controller) {
        expanding.delete(group.key);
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
    stopRowStores.push(
      rowStore.subscribe(() => {
        const { rows: loaded, hasNext, status, error } = rowStore.getState();
        patchGroup(group.key, { rows: loaded, hasNext, status, error });
      }),
    );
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
          for (const controller of expanding.values()) {
            controller.abort();
          }
        }
      };
    },
    toggle: (key) => {
      const group = findGroup(store.get().groups, key);
      if (!group) {
        return;
      }
      if (group.expanded || group.children || expanding.has(key)) {
        patchGroup(key, { expanded: !group.expanded });
        return;
      }
      if (group.path.length < query.group.length) {
        void loadChildren(group);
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
    reload: () => {
      for (const controller of expanding.values()) {
        controller.abort();
      }
      expanding.clear();
      stopRowStores.splice(0).forEach((stop) => stop());
      rowStores.clear();
      const state = store.get();
      store.set({
        ...state,
        loaded: readers > 0 && state.loaded,
        groups: state.groups.map((group) =>
          closedGroup(query.group, group.header, []),
        ),
      });
      if (readers > 0) {
        void load();
      }
    },
  };
}
