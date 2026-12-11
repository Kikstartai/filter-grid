import { isReadableQuery } from "./capabilities.ts";
import {
  getSortField,
  holdsText,
  isNumberType,
  resolveKeyField,
  type BaseFieldDef,
  type BaseGridDef,
  type SortDirection,
} from "./grid-def.ts";
import { parseInstant } from "./instant.ts";
import { SourceError, type Problem } from "./problems.ts";
import {
  isValidFieldValue,
  validateFilterOps,
  validateQueryValues,
} from "./query-validate.ts";
import type { QueryState } from "./query-state.ts";

export interface OrderKey {
  field: BaseFieldDef;
  direction: SortDirection;
}

export type CursorValue = string | null;

export const PAGE_LIMIT_DEFAULT = 200;
export const PAGE_LIMIT_MAX = 1000;

const CURSOR_TEXT_MAX = 2000;
const CURSOR_NUMBER = /^-?\d{1,40}(\.\d{1,40})?(e[+-]?\d{1,3})?$/i;

function requireOrderField(def: BaseGridDef, key: string): BaseFieldDef {
  const field = getSortField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  return field;
}

// The key follows the first sort column, so one index read forward or backward gives the whole order.
export function listOrderKeys(
  def: BaseGridDef,
  query: Pick<QueryState, "sort">,
): OrderKey[] {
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

export type NullsPlacement = "first" | "last";

export interface OrderTerm {
  field: string;
  direction: SortDirection;
  nulls: NullsPlacement;
}

// Ascending puts blanks last and descending puts them first: the SQL default, the placement one index serves both ways.
export function toOrderTerm(key: OrderKey): OrderTerm {
  return {
    field: key.field.key,
    direction: key.direction,
    nulls: key.direction === "asc" ? "last" : "first",
  };
}

export function listOrderTerms(
  def: BaseGridDef,
  query: Pick<QueryState, "sort">,
): OrderTerm[] {
  return listOrderKeys(def, query).map(toOrderTerm);
}

export function validateRead(
  def: BaseGridDef,
  query: QueryState,
): Problem | null {
  const problem =
    validateFilterOps(def, query) ?? validateQueryValues(def, query);
  if (problem) {
    return problem;
  }
  if (!isReadableQuery(def, query)) {
    return { code: "invalid_query", params: {} };
  }
  return null;
}

// A cursor holds what a source read from a row, which is wider than what a filter may be given: a float8 prints small and large numbers with an exponent, and a text value may be empty.
export function isCursorValue(
  def: BaseGridDef,
  field: BaseFieldDef,
  value: CursorValue,
): boolean {
  if (value === null) {
    return field.nullable === true;
  }
  if (holdsText(field)) {
    return value.length <= CURSOR_TEXT_MAX && !value.includes("\u0000");
  }
  if (isNumberType(field.type)) {
    return CURSOR_NUMBER.test(value);
  }
  if (field.type === "datetime") {
    return parseInstant(value) !== null;
  }
  return isValidFieldValue(def, field.key, value);
}

export function normalizePageLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit < 1) {
    return PAGE_LIMIT_DEFAULT;
  }
  return Math.min(Math.floor(limit), PAGE_LIMIT_MAX);
}
