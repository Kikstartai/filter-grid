import { listGridCapabilities } from "./capabilities.ts";
import {
  getField,
  getSortField,
  readRowKey,
  resolveKeyField,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type SortDirection,
} from "./grid-def.ts";
import { SourceError, type Problem } from "./problems.ts";
import { validateFilterOps, validateQueryValues } from "./query-validate.ts";
import type { QueryState } from "./query-state.ts";

export interface OrderKey {
  field: BaseFieldDef;
  direction: SortDirection;
}

const CURSOR_PARTS_MAX = 8;

function requireOrderField(def: BaseGridDef, key: string): BaseFieldDef {
  const field = getSortField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  return field;
}

// The key follows the first sort column, so one index read forward or backward gives the whole order.
export function listOrderKeys(def: BaseGridDef, query: QueryState): OrderKey[] {
  return [
    ...query.sort.map((sort) => ({
      field: requireOrderField(def, sort.field),
      direction: sort.direction,
    })),
    {
      field: requireOrderField(def, resolveKeyField(def)),
      direction: query.sort[0]?.direction ?? "asc",
    },
  ];
}

// A source's own refusal runs after the values and before the grid's shape, so a refusal that names a field wins over the bare invalid_query.
export function validateRead(
  def: BaseGridDef,
  query: QueryState,
  validateSource: (query: QueryState) => Problem | null = () => null,
): Problem | null {
  const problem =
    validateFilterOps(def, query) ??
    validateQueryValues(def, query) ??
    validateSource(query);
  if (problem) {
    return problem;
  }
  // The keyset compares the last row's sort values, so a column that may hold no value cannot page.
  const blank = query.sort.find((sort) => getField(def, sort.field)?.nullable);
  if (blank) {
    return { code: "sort_nullable", params: { field: blank.field } };
  }
  if (!listGridCapabilities(def).allows(query)) {
    return { code: "invalid_query", params: {} };
  }
  return null;
}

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

export function encodeCursor(values: string[]): string {
  return encodeBase64Url(JSON.stringify(values));
}

export function decodeCursor(raw: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(decodeBase64Url(raw));
    if (
      !Array.isArray(parsed) ||
      parsed.length < 1 ||
      parsed.length > CURSOR_PARTS_MAX ||
      !parsed.every((part) => typeof part === "string")
    ) {
      return null;
    }
    return parsed as string[];
  } catch {
    return null;
  }
}

export function toNextCursor(
  def: BaseGridDef,
  query: QueryState,
  row: GridRow,
): string {
  const values = query.sort.map((sort) => {
    const value = row[sort.field];
    if (value === null || value === undefined) {
      throw new Error(`sort column ${sort.field} is missing from the row`);
    }
    return String(value);
  });
  return encodeCursor([...values, readRowKey(def, row)]);
}
