import {
  getField,
  indexId,
  isCurrencyCode,
  resolveKeyField,
  listDefaultSortProblems,
  listIndexProblems,
  type BaseFieldDef,
  type IndexDef,
  type IndexProblem,
  type IndexRuleCode,
  type ProblemParams,
  type SortIndexDef,
} from "@kikstart/query-grid";

import { isIdentifier } from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

type IndexMessage = (params: ProblemParams, role: string) => string;

const SEARCH_TYPES: BaseFieldDef["type"][] = [
  "text",
  "enum",
  "integer",
  "money",
  "id",
];

export function describeSearch(columns: string[]): string {
  return `search over ${columns.join(", ")}`;
}

export function describeIndex(index: SortIndexDef): string {
  const filters = index.filter.length
    ? index.filter.map((key) => `${key} =`).join(", ")
    : "no filter";
  const [first, ...then] = index.sort;
  const order = then.length ? `, then ${then.join(", ")}` : "";
  return `${filters}, sort ${first ?? ""}${order}`;
}

export function describeTextIndex(column: string): string {
  return `text match on ${column}`;
}

export function describeArrayIndex(column: string): string {
  return `overlap on ${column}`;
}

function validateSearch(def: PostgresGridDef, columns: string[]): string[] {
  const problems: string[] = [];
  if (columns.length === 0) {
    problems.push("the search lists no columns");
  }
  for (const key of columns) {
    const field = getField(def, key);
    if (!field) {
      problems.push(`searchFields: unknown field ${key}`);
      continue;
    }
    if (!SEARCH_TYPES.includes(field.type)) {
      problems.push(
        `searchFields: ${key} is a ${field.type}, which has no immutable text form to index`,
      );
    }
  }
  return problems;
}

const UNKNOWN_ROLES: Record<string, string> = {
  sort: "sort field",
  filter: "filter field",
  text: "text field",
  array: "array field",
};

const INDEX_MESSAGES: Record<IndexRuleCode, IndexMessage> = {
  index_unknown_field: ({ field }, role) =>
    `unknown ${UNKNOWN_ROLES[role] ?? "field"} ${field}`,
  index_duplicate: ({ value }, role) =>
    role === "sort"
      ? `${value} is sorted on twice`
      : `${value} is declared twice`,
  index_nullable_sort: () => "a nullable field cannot be a keyset sort",
  index_no_sort: () => "an index needs at least one sort column",
  index_sort_is_filter: ({ field }) =>
    `${field} is both a filter and a sort column`,
  index_array_sort: ({ field }) => `${field} is an array, which has no order`,
  index_array_filter: ({ field }) =>
    `${field} is an array; its index is { array: "${field}" }`,
  index_sort_repeats: ({ field }) =>
    `${field} is the key, which ends every order`,
  index_order_too_long: ({ max }) => `an order has at most ${max} columns`,
  index_not_text: ({ field }) => `${field} is not a text field without options`,
  index_not_array: ({ field }) => `${field} is not an array field`,
  default_sort_empty: () => "the default order names no field",
  default_sort_mixed_direction: ({ field }) =>
    `${field} runs against the first column, and one index read gives every column one direction`,
  default_sort_no_index: ({ value }) =>
    `no index with no filter sorts on exactly ${String(value).split(">").join(", ")}`,
};

function describeIndexProblem(
  indexes: IndexDef[],
  { code, params }: IndexProblem,
): string {
  const [list, at, role = ""] = String(params.path).split(".");
  if (list !== "indexes") {
    return `${list}: ${INDEX_MESSAGES[code](params, role)}`;
  }
  const id = indexId(indexes[Number(at)]);
  if (role === "") {
    return `index ${id} is declared twice`;
  }
  return `index ${id}: ${INDEX_MESSAGES[code](params, role)}`;
}

function isWellFormed(index: IndexDef): boolean {
  if ("text" in index) {
    return typeof index.text === "string";
  }
  if ("array" in index) {
    return typeof index.array === "string";
  }
  return Array.isArray(index.filter) && Array.isArray(index.sort);
}

function validateIndexes(def: PostgresGridDef): string[] {
  const indexes = def.indexes.filter(isWellFormed);
  const shapes = def.indexes.length - indexes.length;
  const checked = { ...def, indexes };
  const ordered = Array.isArray(def.defaultSort);
  return [
    ...Array.from(
      { length: shapes },
      () =>
        "an index is { filter, sort }, { text } or { array }; the search columns are `search` on the def",
    ),
    ...(ordered ? [] : ["the default order is a list of { field, direction }"]),
    ...[
      ...listIndexProblems(checked),
      ...(ordered ? listDefaultSortProblems(checked) : []),
    ].map((problem) => describeIndexProblem(indexes, problem)),
  ];
}

export const AGGREGATE_ROWS_MAX = 10_000;

function validateAggregate(def: PostgresGridDef): string[] {
  const problems: string[] = [];
  const keys = def.aggregateBy ?? [];
  for (const key of keys) {
    const field = getField(def, key);
    if (!field?.options || field.nullable) {
      problems.push(
        `aggregateBy: ${key} is not a non-null field with fixed options`,
      );
    }
  }
  const repeated = keys.filter((key, at) => keys.indexOf(key) !== at);
  for (const key of new Set(repeated)) {
    problems.push(`aggregateBy: ${key} is declared twice`);
  }
  if (keys.length > 0 && !def.aggregateTable) {
    problems.push("aggregateBy needs an aggregateTable");
  }
  if (keys.length === 0 && def.aggregateTable) {
    problems.push("aggregateTable needs at least one aggregateBy field");
  }
  const rows = keys.reduce(
    (product, key) => product * (getField(def, key)?.options?.length ?? 1),
    1,
  );
  if (rows > AGGREGATE_ROWS_MAX) {
    problems.push(
      `aggregateBy: ${keys.join(", ")} make ${rows} aggregate rows, over ${AGGREGATE_ROWS_MAX}`,
    );
  }
  const lane = def.laneField;
  if (lane !== undefined && !getField(def, lane)?.options) {
    problems.push(`laneField: ${lane} is not a field with options`);
  }
  if (lane !== undefined && keys.length > 0 && !keys.includes(lane)) {
    problems.push(`laneField: ${lane} is not one of aggregateBy`);
  }
  return problems;
}

function validateTotals(def: PostgresGridDef): string[] {
  const problems: string[] = [];
  const totals = def.totalFields ?? [];
  for (const key of totals) {
    const field = getField(def, key);
    const summable = field?.type === "money" || field?.type === "integer";
    if (!summable || field?.nullable) {
      problems.push(`total: ${key} is not a non-null money or integer field`);
    }
  }
  const repeated = totals.filter((key, at) => totals.indexOf(key) !== at);
  for (const key of new Set(repeated)) {
    problems.push(`total: ${key} is declared twice`);
  }
  return problems;
}

function validateReorderField(def: PostgresGridDef): string[] {
  const key = def.reorderField;
  if (key === undefined) {
    return [];
  }
  if (!isIdentifier(key)) {
    return [`reorderField: ${key} is not a plain column name`];
  }
  if (getField(def, key)) {
    return [
      `reorderField: ${key} is a field; the reorder column is never one of the fields`,
    ];
  }
  return [];
}

export function validateGridDef(def: PostgresGridDef): string[] {
  const problems: string[] = [];
  const key = resolveKeyField(def);
  const keyField = getField(def, key);
  if (!keyField) {
    problems.push(`the grid has no "${key}" field`);
  } else if (keyField.nullable || keyField.type === "array") {
    problems.push(`the key field "${key}" must hold one value in every row`);
  }
  if (def.searchFields) {
    problems.push(...validateSearch(def, def.searchFields));
  }
  problems.push(...validateIndexes(def));
  problems.push(...validateReorderField(def));
  problems.push(...validateAggregate(def), ...validateTotals(def));
  for (const field of def.fields) {
    if (field.currency !== undefined && !isCurrencyCode(field.currency)) {
      problems.push(`${field.key}: ${field.currency} is not a currency code`);
    }
  }
  return problems;
}
