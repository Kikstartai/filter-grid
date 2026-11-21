import {
  getField,
  getSortField,
  isDateType,
  isNumberType,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
  type SortState,
  readRowKey,
  resolveKeyField,
} from "./grid-def.ts";

export function toComparable(
  field: BaseFieldDef,
  value: GridValue,
): string | number | null {
  if (value === null || value === "") {
    return null;
  }
  if (Array.isArray(value)) {
    return value.join(" ").toLowerCase();
  }
  if (isNumberType(field.type)) {
    return Number(value);
  }
  if (isDateType(field.type)) {
    return Date.parse(String(value));
  }
  return String(value).toLowerCase();
}

// NaN compares false with everything, so a value that does not read as a number or a date sorts as blank instead of scrambling the rows around it.
function normalizeSortValue(
  value: string | number | null,
): string | number | null {
  return Number.isNaN(value) ? null : value;
}

function compareValues(
  a: string | number | null,
  b: string | number | null,
): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return a < b ? -1 : 1;
}

function toKeyComparable(def: BaseGridDef): (row: GridRow) => string | number {
  const field = getField(def, resolveKeyField(def));
  return field && isNumberType(field.type)
    ? (row) => Number(row[field.key])
    : (row) => readRowKey(def, row);
}

interface SortKey {
  field: BaseFieldDef;
  sign: number;
}

function toSortKey(def: BaseGridDef, sort: SortState): SortKey | null {
  const field = getSortField(def, sort.field);
  return field ? { field, sign: sort.direction === "asc" ? 1 : -1 } : null;
}

export function sortRows(
  def: BaseGridDef,
  rows: GridRow[],
  sort: SortState[],
): GridRow[] {
  const [lead, ...then] = sort;
  const first = lead ? toSortKey(def, lead) : null;
  if (!first) {
    return rows;
  }
  const keys = [first, ...then.flatMap((item) => toSortKey(def, item) ?? [])];
  const keyOf = toKeyComparable(def);
  return rows
    .map((row) => ({
      row,
      key: keyOf(row),
      values: keys.map((key) =>
        normalizeSortValue(toComparable(key.field, row[key.field.key] ?? null)),
      ),
    }))
    .sort((a, b) => {
      for (let at = 0; at < keys.length; at++) {
        const order = compareValues(a.values[at], b.values[at]);
        if (order !== 0) {
          return order * keys[at].sign;
        }
      }
      return compareValues(a.key, b.key) * first.sign;
    })
    .map((keyed) => keyed.row);
}
