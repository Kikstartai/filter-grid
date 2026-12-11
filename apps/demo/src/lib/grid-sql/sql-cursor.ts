import {
  getField,
  isCursorValue,
  listOrderKeys,
  readRowKey,
  SourceError,
  toWireValue,
  type BaseGridDef,
  type CursorValue,
  type GridRow,
  type QueryState,
} from "@kikstart/filter-grid";

// The demo's cursor is the last row's sort values and then its key, as JSON in base64url; a blank sort value is null, the key never is.
export function encodeCursor(values: CursorValue[]): string {
  return Buffer.from(JSON.stringify(values)).toString("base64url");
}

export function toNextCursor(
  def: BaseGridDef,
  query: QueryState,
  row: GridRow,
): string {
  const values = query.sort.map((sort): CursorValue => {
    const field = getField(def, sort.field);
    const value = field ? toWireValue(field, row[sort.field]) : row[sort.field];
    return value === null || value === undefined ? null : String(value);
  });
  return encodeCursor([...values, readRowKey(def, row)]);
}

function parseCursor(raw: string): unknown {
  try {
    return JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function decodeCursor(
  def: BaseGridDef,
  query: QueryState,
  raw: string,
): CursorValue[] {
  const keys = listOrderKeys(def, query);
  const values = parseCursor(raw);
  if (
    !Array.isArray(values) ||
    values.length !== keys.length ||
    values[values.length - 1] === null ||
    !keys.every(
      (key, at) =>
        (typeof values[at] === "string" || values[at] === null) &&
        isCursorValue(def, key.field, values[at]),
    )
  ) {
    throw new SourceError("invalid_cursor");
  }
  return values as CursorValue[];
}
