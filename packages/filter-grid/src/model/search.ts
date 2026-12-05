import { toNumberBound } from "./filter-values.ts";
import {
  getField,
  listSearchFields,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldType,
  type GridRow,
} from "./grid-def.ts";

export const SEARCH_WORD_MAX = 8;

const SEARCH_NUMBER = /^-?\d{1,15}(?:\.(\d{1,15}))?$/;

const DECIMALS_ALLOWED: Partial<Record<FieldType, number>> = {
  integer: 0,
  money: 2,
};

export interface SearchMatch {
  field: BaseFieldDef;
  op: "contains" | "eq";
  value: string;
}

export function listSearchWords(search: string): string[] {
  return search
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "")
    .slice(0, SEARCH_WORD_MAX);
}

// A number field matches a word only when the word is that number, by the same conversion a filter uses, so "15" never matches 150.
function toSearchMatch(field: BaseFieldDef, word: string): SearchMatch | null {
  if (field.type === "text" || field.type === "enum") {
    return { field, op: "contains", value: word };
  }
  const parsed = SEARCH_NUMBER.exec(word);
  const allowed = DECIMALS_ALLOWED[field.type];
  if (
    !parsed ||
    (allowed !== undefined && (parsed[1] ?? "").length > allowed)
  ) {
    return null;
  }
  const value = toNumberBound(field, Number(word));
  return value === null ? null : { field, op: "eq", value };
}

// One list per word, each the fields that word may match: a row matches when every word matches at least one of its fields.
export function listSearchMatches(
  def: BaseGridDef,
  search: string,
  keys: string[] = listSearchFields(def),
): SearchMatch[][] {
  const fields = keys.flatMap((key) => getField(def, key) ?? []);
  return listSearchWords(search).map((word) =>
    fields.flatMap((field) => toSearchMatch(field, word) ?? []),
  );
}

function matchesWord(row: GridRow, match: SearchMatch): boolean {
  const value = row[match.field.key];
  if (value === null || value === undefined) {
    return false;
  }
  if (match.op === "eq") {
    return Number(value) === Number(match.value);
  }
  return String(value).toLowerCase().includes(match.value.toLowerCase());
}

export function createSearchTest(
  def: BaseGridDef,
  search: string,
  keys: string[] = listSearchFields(def),
): (row: GridRow) => boolean {
  const words = listSearchMatches(def, search, keys);
  return (row) =>
    words.every((matches) => matches.some((match) => matchesWord(row, match)));
}
