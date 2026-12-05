import { toNumberBound } from "./filter-values.ts";
import { DECIMAL } from "./query-validate.ts";
import {
  getField,
  listSearchFields,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldType,
  type GridRow,
} from "./grid-def.ts";

export const SEARCH_WORD_MAX = 8;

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
  const allowed = DECIMALS_ALLOWED[field.type];
  const decimals = word.split(".")[1]?.length ?? 0;
  if (!DECIMAL.test(word) || (allowed !== undefined && decimals > allowed)) {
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

type RowTest = (row: GridRow) => boolean;

function toRowTest({ field, op, value }: SearchMatch): RowTest {
  if (op === "eq") {
    const number = Number(value);
    return (row) =>
      row[field.key] !== null && Number(row[field.key]) === number;
  }
  const needle = value.toLowerCase();
  return (row) =>
    String(row[field.key] ?? "")
      .toLowerCase()
      .includes(needle);
}

export function createSearchTest(
  def: BaseGridDef,
  search: string,
  keys: string[] = listSearchFields(def),
): RowTest {
  const words = listSearchMatches(def, search, keys).map((matches) =>
    matches.map(toRowTest),
  );
  return (row) => words.every((tests) => tests.some((test) => test(row)));
}
