import { describe, expect, test } from "bun:test";

import type { DataSource } from "@kikstart/filter-grid";

import { DataGrid } from "./data-grid.tsx";
import { ExportButton } from "./export-button.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { createMemoryDataSource, renderLoaded } from "./grid.fixture.tsx";
import {
  GridEditContext,
  type EditCellView,
  type GridEditing,
} from "./grid-edit.ts";

const noop = () => undefined;

const PLAIN: EditCellView = {
  mark: null,
  readOnly: false,
  reason: null,
  describedBy: null,
  text: null,
  editing: false,
};

function cellTag(html: string, row: string, field: string): string {
  const rowAt = html.indexOf(`data-row-id="${row}"`);
  const at = html.indexOf(`data-field="${field}"`, rowAt);
  return html.slice(html.lastIndexOf("<div", at), html.indexOf("</div>", at));
}

describe("a row in Edit mode draws what its edit view says", () => {
  const editing: GridEditing = {
    Row: ({ children, row }) =>
      children(
        row.id === "row-0"
          ? {
              row: { ...row, name: "Drafted name" },
              unmatched: "No longer matches the filters.",
              cells: {
                name: { ...PLAIN, mark: "changed", describedBy: "note-1" },
                number: {
                  ...PLAIN,
                  mark: "invalid",
                  text: "12x",
                  reason: "Enter a whole number.",
                },
                status: { ...PLAIN, editing: true },
                id: { ...PLAIN, readOnly: true, reason: "ID can't be edited." },
              },
            }
          : { row, unmatched: null, cells: {} },
      ),
    Editor: ({ field, index }) => (
      <span data-test-editor={`${field.key}:${index}`} />
    ),
    readOnly: {},
    attachSheet: () => noop,
    onCellKeyDown: () => false,
    onCellDoubleClick: noop,
  };
  const loaded = renderLoaded(
    <GridEditContext value={editing}>
      <DataGrid />
    </GridEditContext>,
    { queryString: "sort=id.asc" },
  );

  test("an invalid cell shows the typed text with its reason", async () => {
    const number = cellTag(await loaded, "row-0", "number");
    expect(number).toContain('data-edit="invalid"');
    expect(number).toContain('aria-invalid="true"');
    expect(number).toContain('title="Enter a whole number."');
    expect(number).toContain("<bdi>12x</bdi>");
  });
});

describe("the grid's composed parts", () => {
  test("a row label names each row's actions", async () => {
    const html = await renderLoaded(
      <DataGrid
        rowActions={() => null}
        rowLabel={(row) => `Order ${String(row.number)}`}
      />,
    );
    expect(html).toContain('aria-label="Actions for Order 1000"');
    expect(html.match(/aria-label="Actions for Order \d+"/g)).toHaveLength(
      TEST_ROWS.length,
    );
  });
});

describe("the export button", () => {
  test("is absent when the grid cannot export", async () => {
    const memory = createMemoryDataSource(TEST_GRID_DEF, TEST_ROWS);
    const source: DataSource = {
      ...memory,
      features: { ...memory.features, export: false },
    };
    expect(await renderLoaded(<ExportButton />, { source })).toBe("");
  });
});

describe("a calculated column", () => {
  const def = {
    ...TEST_GRID_DEF,
    fields: [
      ...TEST_GRID_DEF.fields,
      {
        key: "sum",
        label: "Sum",
        type: "integer" as const,
        expression: "[total] + [number]",
      },
    ],
  };
  const editing: GridEditing = {
    Row: ({ children, row }) =>
      children(
        row.id === "row-0"
          ? {
              row: { ...row, total: 5 },
              unmatched: null,
              cells: { total: { ...PLAIN, mark: "changed" } },
            }
          : { row, unmatched: null, cells: {} },
      ),
    Editor: () => null,
    readOnly: {},
    attachSheet: () => noop,
    onCellKeyDown: () => false,
    onCellDoubleClick: noop,
  };

  test("shows its value worked out from the row", async () => {
    const html = await renderLoaded(<DataGrid />, {
      def,
      queryString: "sort=id.asc",
    });
    expect(cellTag(html, "row-1", "sum")).toContain("<bdi>1,201</bdi>");
  });

  test("is worked out from the row with its drafts laid over it", async () => {
    const html = await renderLoaded(
      <GridEditContext value={editing}>
        <DataGrid />
      </GridEditContext>,
      { def, queryString: "sort=id.asc" },
    );
    expect(cellTag(html, "row-0", "sum")).toContain("<bdi>1,005</bdi>");
    expect(cellTag(html, "row-1", "sum")).toContain("<bdi>1,201</bdi>");
  });
});
