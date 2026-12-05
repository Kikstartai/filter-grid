import { createFilterTest } from "./filter-values.ts";
import { getField, type BaseGridDef, type GridRow } from "./grid-def.ts";
import { isCombineOr } from "./capabilities.ts";
import type { QueryState } from "./query-state.ts";
import { createSearchTest } from "./search.ts";

export type RowTest = (row: GridRow) => boolean;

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
  const search =
    query.search === null
      ? null
      : createSearchTest(def, query.search, searchFields);
  return (row) =>
    (or ? tests.some((test) => test(row)) : tests.every((test) => test(row))) &&
    (search === null || search(row));
}

export function createRowMatch(
  def: BaseGridDef,
  searchFields: string[],
): (query: QueryState, row: GridRow) => boolean {
  const matchers = new WeakMap<QueryState, RowTest>();
  return (query, row) => {
    let matcher = matchers.get(query);
    if (!matcher) {
      matcher = createRowMatcher(def, query, searchFields);
      matchers.set(query, matcher);
    }
    return matcher(row);
  };
}
