import {
  toWireRows,
  type BaseGridDef,
  type GridRow,
  type PageResult,
  type QueryState,
  encodeRowCursor,
} from "@kikstart/filter-grid";

// A read fetches one row past the limit, so whether a next page exists is known without a count; each value takes its one form on a page.
export function toPage(
  def: BaseGridDef,
  query: QueryState,
  fetched: GridRow[],
  limit: number,
): PageResult {
  const rows = toWireRows(def, fetched.slice(0, limit));
  const last = fetched[limit - 1];
  return {
    rows,
    nextCursor:
      fetched.length > limit && last ? encodeRowCursor(def, query, last) : null,
  };
}
