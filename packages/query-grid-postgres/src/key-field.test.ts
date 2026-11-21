import { describe, expect, test } from "bun:test";

import type { QueryState } from "@kikstart/query-grid";

import { decodeCursor } from "./cursor.ts";
import { validateGridDef } from "./index-defs.ts";
import { listIndexDdl } from "./schema-ddl.ts";
import { buildPageSql, buildRowSql, toPageResult } from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

const CUSTOMERS_DEF: PostgresGridDef = {
  id: "customers",
  table: "customers",
  key: "customer_no",
  defaultSort: [{ field: "rank", direction: "asc" }],
  fields: [
    { key: "customer_no", label: "Customer", type: "text" },
    { key: "rank", label: "Rank", type: "integer" },
  ],
  indexes: [{ filter: [], sort: ["rank"] }],
};

const BASE: QueryState = {
  filters: [],
  group: null,
  combine: "and",
  search: null,
  sort: CUSTOMERS_DEF.defaultSort,
  cursor: null,
};

describe("a grid keyed on customer_no", () => {
  test("the def is valid without an id field", () => {
    expect(validateGridDef(CUSTOMERS_DEF)).toEqual([]);
  });

  test("a key naming no field is a problem", () => {
    expect(validateGridDef({ ...CUSTOMERS_DEF, key: "nope" })).toContain(
      'the grid has no "nope" field',
    );
  });

  test("a nullable key is a problem", () => {
    const fields = CUSTOMERS_DEF.fields.map((field) =>
      field.key === "customer_no" ? { ...field, nullable: true } : field,
    );
    expect(validateGridDef({ ...CUSTOMERS_DEF, fields })).toContain(
      'the key field "customer_no" must hold one value in every row',
    );
  });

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

  test("every ordered index ends with the key column", () => {
    expect(listIndexDdl(CUSTOMERS_DEF).map((index) => index.ddl)).toEqual([
      "CREATE INDEX CONCURRENTLY IF NOT EXISTS auto_customers_rank ON customers USING btree (rank, customer_no);",
    ]);
  });
});
