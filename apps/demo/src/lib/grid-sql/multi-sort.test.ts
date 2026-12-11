import { describe, expect, test } from "bun:test";

import {
  defaultQuery,
  type QueryState,
  type SortDirection,
} from "@kikstart/filter-grid";

import { encodeCursor } from "./sql-cursor";
import { TEST_DEF, offerAll } from "./sql-def.fixture";
import { buildPageSql } from "./sql-reads";
import type { SqlGridDef } from "./sql-def";

const DEF: SqlGridDef = TEST_DEF;
const BASE = defaultQuery(DEF);
const ID = "018f4b5e-0000-7000-8000-000000000001";

function sorted(
  sorts: [string, SortDirection][],
  query: QueryState = BASE,
): QueryState {
  return {
    ...query,
    sort: sorts.map(([field, direction]) => ({ field, direction })),
  };
}

describe("a composite order an index declares", () => {
  const query = sorted([
    ["number", "desc"],
    ["total", "desc"],
  ]);

  test("a cursor of the wrong length or with a bad value is refused", () => {
    const short = encodeCursor(["7", ID]);
    const bad = encodeCursor(["7", "abc", ID]);
    for (const cursor of [short, bad]) {
      expect(() => buildPageSql(DEF, { ...query, cursor }, 50)).toThrow();
    }
  });

  test("a cursor takes a number as the server printed it", () => {
    const def: SqlGridDef = offerAll({
      ...DEF,
      fields: [...DEF.fields, { key: "rate", label: "Rate", type: "decimal" }],
    });
    const byRate = sorted([
      ["created_at", "desc"],
      ["rate", "desc"],
      ["name", "desc"],
    ]);
    const cursor = encodeCursor([
      "2026-01-01T00:00:00.000000Z",
      "1e-7",
      "",
      ID,
    ]);
    const sql = buildPageSql(def, { ...byRate, cursor }, 20);
    expect(sql.values).toEqual(["2026-01-01T00:00:00.000000Z", "1e-7", "", ID]);
    const bad = encodeCursor([
      "2026-01-01T00:00:00.000000Z",
      "1e-7; DROP",
      "",
      ID,
    ]);
    expect(() => buildPageSql(def, { ...byRate, cursor: bad }, 20)).toThrow();
    const nul = encodeCursor([
      "2026-01-01T00:00:00.000000Z",
      "1",
      "a\u0000b",
      ID,
    ]);
    expect(() => buildPageSql(def, { ...byRate, cursor: nul }, 20)).toThrow();
  });
});
