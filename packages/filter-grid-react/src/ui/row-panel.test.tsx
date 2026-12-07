import { describe, expect, test } from "bun:test";

import { DataGrid } from "./data-grid.tsx";
import { TEST_GRID_DEF } from "./fields.fixture.ts";
import { renderLoaded } from "./grid.fixture.tsx";
import { RowPanel, RowPanelLayout } from "./row-panel.tsx";

describe("the row panel", () => {
  test("a grid without one renders no panel and marks no row", async () => {
    const html = await renderLoaded(<DataGrid />, { queryString: "row=row-1" });
    expect(html).not.toContain('data-part="row-panel"');
    expect(html).not.toContain("data-open-row");
  });

  test("the open row from the URL shows beside the grid with every field", async () => {
    const html = await renderLoaded(
      <RowPanel titleField="number">
        <RowPanelLayout>
          <DataGrid />
        </RowPanelLayout>
      </RowPanel>,
      { queryString: "row=row-1" },
    );
    expect(html).toContain('data-part="row-panel"');
    expect(html).toContain('data-row-panel-status="shown"');
    expect(html).toContain('aria-label="1,001"');
    for (const field of TEST_GRID_DEF.fields) {
      expect(html).toContain(`data-panel-field="${field.key}"`);
    }
    expect(html).toContain('data-row-panel="expand"');
    expect(html).not.toContain('data-part="row-panel-footer"');
  });

  test("the def's sections pick the fields under their labels, and the footer is the application's", async () => {
    const html = await renderLoaded(
      <RowPanel footer={(row) => <span data-edit>{String(row.id)}</span>}>
        <RowPanelLayout>
          <DataGrid />
        </RowPanelLayout>
      </RowPanel>,
      {
        def: {
          ...TEST_GRID_DEF,
          panel: [
            { fields: ["number"] },
            { label: "Money", fields: ["total"] },
          ],
        },
        queryString: "row=row-1",
      },
    );
    expect(html.match(/data-panel-field=/g)).toHaveLength(2);
    expect(html).toContain("<bdi>Money</bdi>");
    expect(html).toContain('<span data-edit="true">row-1</span>');
  });

  test("with no row open the panel is closed and says so to a screen reader only on change", async () => {
    const html = await renderLoaded(
      <RowPanel>
        <RowPanelLayout>
          <DataGrid />
        </RowPanelLayout>
      </RowPanel>,
    );
    expect(html).not.toContain('data-part="row-panel"');
    expect(html).toContain('role="status">Row panel closed</bdi>');
  });
});
