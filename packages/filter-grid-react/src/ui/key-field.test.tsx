import { describe, expect, test } from "bun:test";

import type { BaseGridDef, GridRow } from "@kikstart/filter-grid";

import { DataGrid } from "./data-grid.tsx";
import { renderLoaded } from "./grid.fixture.tsx";

const DEF: BaseGridDef = {
  id: "customers",
  key: "customer_no",
  sorts: ["name"],
  fields: [
    { key: "customer_no", label: "Customer", type: "text" },
    { key: "name", label: "Name", type: "text" },
  ],
  defaultSort: [{ field: "name", direction: "asc" }],
};

const ROWS: GridRow[] = [
  { customer_no: "c-1", name: "Ada" },
  { customer_no: "c-2", name: "Grace" },
];

describe("a grid keyed on customer_no", () => {
  test("rows carry the key field's value as their id", async () => {
    const html = await renderLoaded(<DataGrid />, { def: DEF, rows: ROWS });
    expect(html).toContain('data-row-id="c-1"');
    expect(html).toContain('data-row-id="c-2"');
    expect(html).toContain('data-select-row="c-1"');
  });
});
