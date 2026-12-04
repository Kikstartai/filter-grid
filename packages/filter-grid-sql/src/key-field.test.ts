import { offerAll } from "./sql-def.fixture.ts";
import { describe, expect, test } from "bun:test";

import type { QueryState } from "@kikstart/filter-grid";

import { decodeCursor } from "./sql.ts";
import { buildPageSql, buildRowSql, toPageResult } from "./sql.ts";
import type { SqlGridDef } from "./sql-def.ts";

const CUSTOMERS_DEF: SqlGridDef = offerAll({
  id: "customers",
  relation: "customers",
  key: "customer_no",
  defaultSort: [{ field: "rank", direction: "asc" }],
  fields: [
    { key: "customer_no", label: "Customer", type: "text" },
    { key: "rank", label: "Rank", type: "integer" },
  ],
  indexes: [{ filter: [], sort: ["rank"] }],
});

const BASE: QueryState = {
  filters: [],
  group: [],
  combine: "and",
  search: null,
  sort: CUSTOMERS_DEF.defaultSort,
  cursor: null,
};

describe("a grid keyed on customer_no", () => {
  test("pages order by the key last", () => {
    expect(buildPageSql(CUSTOMERS_DEF, BASE, 50).text).toEndWith(
      "ORDER BY t.rank ASC, t.customer_no ASC LIMIT 51",
    );
  });

  test("one row is read by the key column", () => {
    const sql = buildRowSql(CUSTOMERS_DEF, "c-1");
    expect(sql.text).toContain("WHERE t.customer_no = $1");
    expect(sql.values).toEqual(["c-1"]);
  });

  test("the cursor carries the key of the last row", () => {
    const rows = [
      { customer_no: "c-1", rank: 1 },
      { customer_no: "c-2", rank: 2 },
      { customer_no: "c-3", rank: 3 },
    ];
    const page = toPageResult(CUSTOMERS_DEF, BASE, rows, 2);
    expect(decodeCursor(page.nextCursor ?? "")).toEqual({
      sortValues: ["2"],
      id: "c-2",
    });
  });
});
