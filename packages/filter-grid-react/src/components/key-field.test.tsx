import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { GridRow, BaseFieldDef } from "@kikstart/filter-grid";

import { DataGrid } from "./data-grid.tsx";

const FIELDS: BaseFieldDef[] = [
  { key: "customer_no", label: "Customer", type: "text" },
  { key: "name", label: "Name", type: "text" },
];

const ROWS: GridRow[] = [
  { customer_no: "c-1", name: "Ada" },
  { customer_no: "c-2", name: "Grace" },
];

const noop = () => undefined;

describe("a grid keyed on customer_no", () => {
  test("rows carry the key field's value as their id", () => {
    const html = renderToStaticMarkup(
      <DataGrid
        fields={FIELDS}
        keyField="customer_no"
        rows={[]}
        hasNext={false}
        onEndReached={noop}
        loading={false}
        groups={[
          {
            key: "all",
            label: "All",
            count: "2 rows",
            expanded: true,
            rows: ROWS,
            hasNext: false,
            loading: false,
          },
        ]}
        onGroupToggle={noop}
        onGroupLoadMore={noop}
      />,
    );
    expect(html).toContain('data-row-id="c-1"');
    expect(html).toContain('data-row-id="c-2"');
    expect(html).toContain('data-select-row="c-1"');
  });
});
