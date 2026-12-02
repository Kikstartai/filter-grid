import type { BaseGridDef, Problem, QueryState } from "@kikstart/filter-grid";

// A btree over the filter columns, the sort columns and the key.
export interface SortIndexDef {
  filter: string[];
  sort: string[];
}

// A GIN trigram index on one text column.
export interface TextIndexDef {
  text: string;
}

// A GIN index on one array column.
export interface ArrayIndexDef {
  array: string;
}

export type IndexDef = SortIndexDef | TextIndexDef | ArrayIndexDef;

export interface ServerLimits {
  pageLimit: number;
  countCap: number;
  exportLimit: number;
  editLimit: number;
  statementTimeoutMs: number;
}

export interface ServerGridDef extends BaseGridDef, Partial<ServerLimits> {
  table: string;
  indexes: IndexDef[];
}

export const PAGE_LIMIT_MAX = 1000;

export const DEFAULT_SERVER_LIMITS: ServerLimits = {
  pageLimit: 200,
  countCap: 10_000,
  exportLimit: 50_000,
  editLimit: 500,
  statementTimeoutMs: 5000,
};

export function resolveServerLimits(def: ServerGridDef): ServerLimits {
  return {
    pageLimit: Math.min(
      def.pageLimit ?? DEFAULT_SERVER_LIMITS.pageLimit,
      PAGE_LIMIT_MAX,
    ),
    countCap: def.countCap ?? DEFAULT_SERVER_LIMITS.countCap,
    exportLimit: def.exportLimit ?? DEFAULT_SERVER_LIMITS.exportLimit,
    editLimit: def.editLimit ?? DEFAULT_SERVER_LIMITS.editLimit,
    statementTimeoutMs:
      def.statementTimeoutMs ?? DEFAULT_SERVER_LIMITS.statementTimeoutMs,
  };
}

export function listSortIndexes(indexes: IndexDef[]): SortIndexDef[] {
  return indexes.filter((index): index is SortIndexDef => "sort" in index);
}

// The manual order is a sort the demo always indexes, whole and per lane.
export function listGridIndexes(def: ServerGridDef): IndexDef[] {
  const order = def.reorderField;
  if (order === undefined) {
    return def.indexes;
  }
  const lane = def.laneField;
  return [
    ...def.indexes,
    { filter: [], sort: [order] },
    ...(lane === undefined ? [] : [{ filter: [lane], sort: [order] }]),
  ];
}

export function listIndexedFields(def: ServerGridDef): Set<string> {
  return new Set(
    listGridIndexes(def).flatMap((index) => {
      if ("text" in index) {
        return [index.text];
      }
      if ("array" in index) {
        return [index.array];
      }
      return [...index.filter, ...index.sort];
    }),
  );
}

export function listSortedFields(def: ServerGridDef): Set<string> {
  return new Set(
    listSortIndexes(listGridIndexes(def)).flatMap((index) => index.sort),
  );
}

// A per-field check before any SQL: a filtered field must be named by some index, a sorted field must be in some index's sort. What the fields cost together is Postgres's to say, under the statement timeout.
export function validateIndexedFields(
  def: ServerGridDef,
  query: QueryState,
): Problem | null {
  const indexed = listIndexedFields(def);
  const filter = query.filters.find((item) => !indexed.has(item.field));
  if (filter) {
    return { code: "filter_not_indexed", params: { field: filter.field } };
  }
  const sorted = listSortedFields(def);
  const sort = query.sort.find((item) => !sorted.has(item.field));
  if (sort) {
    return { code: "sort_not_indexed", params: { field: sort.field } };
  }
  return null;
}
