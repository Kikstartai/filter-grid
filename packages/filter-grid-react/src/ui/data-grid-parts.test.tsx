import { describe, expect, test } from "bun:test";

import type { BaseGridDef, DataSource } from "@kikstart/filter-grid";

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

  test("a changed cell is marked and shows the drafted value", async () => {
    const name = cellTag(await loaded, "row-0", "name");
    expect(name).toContain('data-edit="changed"');
    expect(name).toContain('aria-describedby="note-1"');
    expect(name).toContain('aria-readonly="false"');
    expect(name).toContain("Drafted name");
  });

  test("an invalid cell shows the typed text with its reason", async () => {
    const number = cellTag(await loaded, "row-0", "number");
    expect(number).toContain('data-edit="invalid"');
    expect(number).toContain('aria-invalid="true"');
    expect(number).toContain('title="Enter a whole number."');
    expect(number).toContain("<bdi>12x</bdi>");
  });

  test("the cell being edited holds the editor", async () => {
    const status = cellTag(await loaded, "row-0", "status");
    expect(status).toContain('data-editing=""');
    expect(status).toContain('data-test-editor="status:0"');
  });

  test("a read-only cell says why, and a row that left the filters is marked", async () => {
    const id = cellTag(await loaded, "row-0", "id");
    expect(id).toContain('data-readonly=""');
    expect(id).toContain('aria-readonly="true"');
    expect(id).toContain('title="ID can&#x27;t be edited."');
    expect(id).toContain('data-unmatched=""');
  });

  test("an untouched row keeps its loaded values and no marks", async () => {
    const name = cellTag(await loaded, "row-1", "name");
    expect(name).toContain("Name 1");
    expect(name).not.toContain("data-edit");
    expect(name).not.toContain("data-unmatched");
    expect(name).not.toContain("aria-readonly");
  });
});

describe("the grid's composed parts", () => {
  test("the body brings the totals row when the def totals a field", async () => {
    const def: BaseGridDef = { ...TEST_GRID_DEF, totalFields: ["total"] };
    const html = await renderLoaded(
      <DataGrid.Root>
        <DataGrid.Body />
      </DataGrid.Root>,
      { def },
    );
    expect(html).toContain('data-part="grid-totals"');
    expect(html).toContain('data-total-field="total"');
  });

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
