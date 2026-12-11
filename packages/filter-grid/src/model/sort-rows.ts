import {
  compareCellValues,
  readCellValue,
  type CellValue,
} from "./cell-value.ts";
import {
  getSortField,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type Sort,
} from "./grid-def.ts";
import { listOrderTerms, type OrderTerm } from "./paging.ts";

interface SortKey {
  field: BaseFieldDef;
  sign: number;
  blankFirst: boolean;
}

function toSortKeys(def: BaseGridDef, order: OrderTerm[]): SortKey[] {
  return order.flatMap((term) => {
    const field = getSortField(def, term.field);
    return field
      ? [
          {
            field,
            sign: term.direction === "asc" ? 1 : -1,
            blankFirst: term.nulls === "first",
          },
        ]
      : [];
  });
}

function compareKeyed(
  keys: SortKey[],
  a: (CellValue | null)[],
  b: (CellValue | null)[],
): number {
  for (let at = 0; at < keys.length; at++) {
    const left = a[at];
    const right = b[at];
    if (left === null || right === null) {
      if (left !== right) {
        return (left === null) === keys[at].blankFirst ? -1 : 1;
      }
      continue;
    }
    const order = compareCellValues(left, right);
    if (order !== 0) {
      return order * keys[at].sign;
    }
  }
  return 0;
}

// The order every source gives: each type compared as a SQL database compares it, text by code point, an empty text as ordinary text, and blanks where the order term puts them.
export function orderRows(
  def: BaseGridDef,
  rows: GridRow[],
  order: OrderTerm[],
): GridRow[] {
  const keys = toSortKeys(def, order);
  return rows
    .map((row) => ({
      row,
      values: keys.map((key) => readCellValue(key.field, row[key.field.key])),
    }))
    .sort((a, b) => compareKeyed(keys, a.values, b.values))
    .map((keyed) => keyed.row);
}

export function sortRows(
  def: BaseGridDef,
  rows: GridRow[],
  sort: Sort[],
): GridRow[] {
  const known = sort.filter((item) => getSortField(def, item.field) !== null);
  if (known.length === 0) {
    return rows;
  }
  return orderRows(def, rows, listOrderTerms(def, { sort: known }));
}

// The rows past a cursor in an order are those that sort after the cursor's values, so a page starts where the last one stopped.
export function createAfterTest(
  def: BaseGridDef,
  order: OrderTerm[],
  values: (string | null)[],
): (row: GridRow) => boolean {
  const keys = toSortKeys(def, order);
  const cursor = keys.map((key, at) => readCellValue(key.field, values[at]));
  return (row) =>
    compareKeyed(
      keys,
      keys.map((key) => readCellValue(key.field, row[key.field.key])),
      cursor,
    ) > 0;
}
