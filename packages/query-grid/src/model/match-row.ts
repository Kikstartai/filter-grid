import { createFilterTest } from "./filter-values.ts";
import { getField, type BaseGridDef, type GridRow } from "./grid-def.ts";
import { isCombineOr } from "./indexes.ts";
import type { QueryState } from "./query-state.ts";

export type RowTest = (row: GridRow) => boolean;

function matchesSearch(
  row: GridRow,
  fields: string[],
  needle: string,
): boolean {
  return fields
    .map((key) => String(row[key] ?? ""))
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

function listRowTests(def: BaseGridDef, query: QueryState): RowTest[] {
  return query.filters.map((filter) => {
    const field = getField(def, filter.field);
    if (!field) {
      return () => false;
    }
    const test = createFilterTest(field, filter);
    return (row) => test(row[filter.field]);
  });
}

export function createRowMatcher(
  def: BaseGridDef,
  query: QueryState,
  searchFields: string[] = [],
): RowTest {
  const tests = listRowTests(def, query);
  const or = isCombineOr(query);
  const needle = query.search?.trim().toLowerCase() ?? null;
  return (row) =>
    (or ? tests.some((test) => test(row)) : tests.every((test) => test(row))) &&
    (needle === null || matchesSearch(row, searchFields, needle));
}

export function matchesQuery(
  def: BaseGridDef,
  row: GridRow,
  query: QueryState,
  searchFields: string[] = [],
): boolean {
  return createRowMatcher(def, query, searchFields)(row);
}
