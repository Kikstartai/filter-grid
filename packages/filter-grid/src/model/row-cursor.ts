import {
  getField,
  readRowKey,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { isCursorValue, listOrderKeys, type CursorValue } from "./paging.ts";
import { SourceError } from "./problems.ts";
import type { QueryState } from "./query-state.ts";
import { toWireValue } from "./wire-value.ts";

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

// A keyset cursor, the memory source's and filter-grid-drizzle's, is the last row's sort values and key, as JSON in base64url; a blank sort value is null, the key never is.
export function encodeRowCursor(
  def: BaseGridDef,
  query: QueryState,
  row: GridRow,
): string {
  const values = query.sort.map((sort): CursorValue => {
    const field = getField(def, sort.field);
    const value = field ? toWireValue(field, row[sort.field]) : row[sort.field];
    return value === null || value === undefined ? null : String(value);
  });
  return encodeBase64Url(JSON.stringify([...values, readRowKey(def, row)]));
}

function parseCursor(raw: string): unknown {
  try {
    return JSON.parse(decodeBase64Url(raw));
  } catch {
    return null;
  }
}

export function decodeRowCursor(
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
