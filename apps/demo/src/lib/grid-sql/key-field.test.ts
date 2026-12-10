import { offerAll, recordingExecutor } from "./sql-def.fixture";
import { describe, expect, test } from "bun:test";

import { type QueryState } from "@kikstart/filter-grid";
import { buildRowQuery, decodeCursor } from "@/lib/grid-query";
import { sqlRows } from "./sql-reads";
import { buildPageSql, printRowSql } from "./sql";
import type { SqlGridDef } from "./sql-def";

const CUSTOMERS_DEF: SqlGridDef = offerAll({
  id: "customers",
  relation: "customers",
  key: "customer_no",
  defaultSort: [{ field: "rank", direction: "asc" }],
  fields: [
    { key: "customer_no", label: "Customer", type: "text" },
    { key: "rank", label: "Rank", type: "integer" },
  ],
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
      "ORDER BY t.rank ASC, t.customer_no COLLATE pg_c_utf8 ASC LIMIT 51",
    );
  });

  test("one row is read by the key column", () => {
    const sql = printRowSql(CUSTOMERS_DEF, buildRowQuery(CUSTOMERS_DEF, "c-1"));
    expect(sql.text).toContain("WHERE t.customer_no = $1");
    expect(sql.values).toEqual(["c-1"]);
  });

  test("the cursor carries the key of the last row", async () => {
    const rows = [
      { customer_no: "c-1", rank: 1 },
      { customer_no: "c-2", rank: 2 },
      { customer_no: "c-3", rank: 3 },
    ];
    const { execute } = recordingExecutor(rows);
    const page = await sqlRows(execute, CUSTOMERS_DEF.relation, CUSTOMERS_DEF, {
      ...BASE,
      limit: 2,
      want: {},
    });
    if (!("rows" in page)) {
      throw new Error("expected a page of rows");
    }
    expect(decodeCursor(page.nextCursor ?? "")).toEqual(["2", "c-2"]);
  });
});
