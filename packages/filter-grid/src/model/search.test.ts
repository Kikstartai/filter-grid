import { describe, expect, test } from "bun:test";

import type { BaseGridDef } from "./grid-def.ts";
import {
  createSearchTest,
  listSearchMatches,
  listSearchWords,
  SEARCH_WORD_MAX,
} from "./search.ts";

const DEF: BaseGridDef = {
  id: "search",
  defaultSort: [{ field: "id", direction: "asc" }],
  fields: [
    { key: "id", label: "Id", type: "integer" },
    { key: "name", label: "Name", type: "text" },
    { key: "count", label: "Count", type: "integer" },
    { key: "price", label: "Price", type: "money" },
    { key: "rate", label: "Rate", type: "decimal" },
  ],
  searchFields: ["name", "count", "price", "rate"],
};

function describeMatches(search: string): string[][] {
  return listSearchMatches(DEF, search).map((matches) =>
    matches.map((match) => `${match.field.key} ${match.op} ${match.value}`),
  );
}

describe("listSearchWords", () => {
  test("splits on whitespace, drops empty words and keeps at most the cap", () => {
    expect(listSearchWords("  alpha \t beta  ")).toEqual(["alpha", "beta"]);
    const many = Array.from({ length: 12 }, (_, at) => `w${at}`);
    expect(listSearchWords(many.join(" "))).toEqual(
      many.slice(0, SEARCH_WORD_MAX),
    );
  });
});

describe("listSearchMatches", () => {
  test("a word that is no number reaches only the text fields", () => {
    expect(describeMatches("acme")).toEqual([["name contains acme"]]);
  });

  test("a whole number reaches every number field, money in minor units", () => {
    expect(describeMatches("12")).toEqual([
      ["name contains 12", "count eq 12", "price eq 1200", "rate eq 12"],
    ]);
  });

  test("a fraction skips the whole-number field, and money takes at most two decimals", () => {
    expect(describeMatches("12.5")).toEqual([
      ["name contains 12.5", "price eq 1250", "rate eq 12.5"],
    ]);
    expect(describeMatches("12.505")).toEqual([
      ["name contains 12.505", "rate eq 12.505"],
    ]);
  });
});

describe("createSearchTest", () => {
  const row = { id: 1, name: "Acme 150", count: 15, price: 999, rate: null };

  test("every word must match some field, in any order", () => {
    expect(createSearchTest(DEF, "15 acme")(row)).toBe(true);
    expect(createSearchTest(DEF, "acme zulu")(row)).toBe(false);
  });

  test("a number field matches by equality, never as a substring", () => {
    expect(createSearchTest(DEF, "9.99")(row)).toBe(true);
    expect(createSearchTest(DEF, "1")(row)).toBe(true);
    expect(createSearchTest(DEF, "5")(row)).toBe(true);
    expect(
      createSearchTest({ ...DEF, searchFields: ["count"] }, "5")(row),
    ).toBe(false);
  });
});
