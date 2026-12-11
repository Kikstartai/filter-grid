import {
  getField,
  isCursorValue,
  listOrderKeys,
  PAGE_LIMIT_DEFAULT,
  PAGE_LIMIT_MAX,
  readRowKey,
  SourceError,
  toWireRows,
  toWireValue,
  type BaseGridDef,
  type CursorValue,
  type GridRow,
  type PageResult,
  type QueryState,
} from "@kikstart/filter-grid";

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join(
    "",
  );
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodeBase64Url(raw: string): string {
  const binary = atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(
    Uint8Array.from(binary, (char) => char.charCodeAt(0)),
  );
}

// The cursor is the last row's sort values and then its key, as JSON in base64url; a blank sort value is null, the key never is.
export function encodeCursor(values: CursorValue[]): string {
  return encodeBase64Url(JSON.stringify(values));
}

function parseCursor(raw: string): unknown {
  try {
    return JSON.parse(decodeBase64Url(raw));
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

function toNextCursor(def: BaseGridDef, query: QueryState, row: GridRow) {
  const values = query.sort.map((sort): CursorValue => {
    const field = getField(def, sort.field);
    const value = field ? toWireValue(field, row[sort.field]) : row[sort.field];
    return value === null || value === undefined ? null : String(value);
  });
  return encodeCursor([...values, readRowKey(def, row)]);
}

// A page asks for at most PAGE_LIMIT_MAX rows, whatever the request says.
export function normalizePageLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit < 1) {
    return PAGE_LIMIT_DEFAULT;
  }
  return Math.min(Math.floor(limit), PAGE_LIMIT_MAX);
}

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
      fetched.length > limit && last ? toNextCursor(def, query, last) : null,
  };
}
