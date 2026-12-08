import type { GridCells } from "./fields.ts";
import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type {
  GroupStoreState,
  BaseGridDef,
  DataSource,
  GridRow,
  QueryState,
} from "@kikstart/filter-grid";

import {
  BadgeCell,
  createLinkCell,
  FieldCell,
  isSafeHref,
  LinkCell,
  ListCell,
} from "./cells.tsx";
import { DataGrid, GroupedModel } from "./data-grid.tsx";
import { ExportButton } from "./export-button.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { SortMenu } from "./sort-menu.tsx";
import { patchSource, renderLoaded } from "./grid.fixture.tsx";

function render(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

function headerSort(html: string, field: string): string {
  const at = html.indexOf(`data-header-sort="${field}"`);
  return at < 0 ? "" : html.slice(html.lastIndexOf("<button", at), at + 400);
}

function refusing(
  def: BaseGridDef,
  rows: GridRow[],
  refuses: (query: QueryState) => boolean,
): DataSource {
  return patchSource({ allows: (query) => !refuses(query) }, def, rows);
}

describe("several sort columns", () => {
  const def: BaseGridDef = {
    ...TEST_GRID_DEF,
    sorts: (TEST_GRID_DEF.sorts ?? []).filter((key) => key !== "note"),
  };
  const source = refusing(
    def,
    TEST_ROWS,
    (query) =>
      query.sort[0].field === "name" ||
      query.sort.some((sort) => sort.field === "status"),
  );
  const loaded = renderLoaded(<DataGrid />, {
    def,
    source,
    queryString: "sort=total.desc,number.asc",
  });

  test("each sorted header shows its direction and its place in the order", async () => {
    const html = await loaded;
    const total = headerSort(html, "total");
    expect(total).toContain('data-sorted="desc"');
    expect(total).toContain('data-sort-position="1"');
    expect(total).toContain('aria-label="Sort by Total"');
    const number = headerSort(html, "number");
    expect(number).toContain('data-sorted="asc"');
    expect(number).toContain('data-sort-position="2"');
    expect(number).toContain('aria-label="Sort by Number, sort column 2"');
    expect(html).toContain('class="qg-header-sort-position"');
  });

  test("a column that can only be added still has its button", async () => {
    const name = headerSort(await loaded, "name");
    expect(name).not.toBe("");
    expect(name).not.toContain("aria-disabled");
  });

  test("a sort the data cannot answer is disabled with its reason", async () => {
    const status = headerSort(await loaded, "status");
    expect(status).toContain('aria-disabled="true"');
    expect(status).toContain('title="Not available with the current query."');
  });

  test("a column that never sorts is a plain label", async () => {
    expect(headerSort(await loaded, "note")).toBe("");
  });

  test("one sort shows no position", async () => {
    const single = await renderLoaded(<DataGrid />, {
      queryString: "sort=total.desc",
    });
    expect(single).toContain('data-sorted="desc"');
    expect(single).not.toContain("qg-header-sort-position");
  });

  test("the Sort button reads the lead sort and counts the further ones", async () => {
    const control = await renderLoaded(<SortMenu />, {
      queryString: "sort=total.desc,number.asc",
    });
    expect(control).toContain('data-sort-more="1"');
    expect(control).toContain("and 1 more sort");
    const two = await renderLoaded(<SortMenu />, {
      queryString: "sort=total.desc,number.asc,name.asc",
    });
    expect(two).toContain("and 2 more sorts");
    expect(two).toContain(">+2<");
    const plain = await renderLoaded(<SortMenu />, {
      queryString: "sort=total.desc",
    });
    expect(plain).not.toContain("data-sort-more");
  });
});

describe("the export button", () => {
  test("names itself", async () => {
    const idle = await renderLoaded(<ExportButton />);
    expect(idle).toContain("data-export");
    expect(idle).toContain("<bdi>Export CSV</bdi>");
    expect(idle).not.toContain("aria-disabled");
    expect(idle).not.toContain('role="alert"');
  });
});

describe("selection for bulk actions", () => {
  test("the selection bar is in the default grid, hidden while nothing is selected", async () => {
    const html = await renderLoaded(<DataGrid />);
    expect(html).toContain('data-part="grid-selection"');
    expect(html).toContain('class="qg-selection qg-selection-empty"');
    expect(html).toContain("<bdi>Clear selection</bdi>");
    expect(html).not.toContain("data-select-matching");
  });

  test("the toolbar stacks its line and the selection bar in one cell", async () => {
    const html = await renderLoaded(
      <DataGrid.Root>
        <DataGrid.Toolbar>
          <DataGrid.Status />
          <DataGrid.Selection />
        </DataGrid.Toolbar>
        <DataGrid.Body />
      </DataGrid.Root>,
    );
    expect(html).toMatch(
      /<div class="qg-selection-cell" data-part="grid-top"><div class="qg-grid-toolbar">.*?<\/div><div [^>]*data-part="grid-selection"/,
    );
    expect(html.match(/data-part="grid-selection"/g)).toHaveLength(1);
  });

  test("a host puts its bulk actions in the bar", async () => {
    const html = await renderLoaded(
      <DataGrid.Root>
        <DataGrid.Selection>
          <span data-bulk>Archive</span>
        </DataGrid.Selection>
        <DataGrid.Body />
      </DataGrid.Root>,
    );
    expect(html).toContain(
      '<span class="qg-selection-actions"><span data-bulk="true">Archive</span></span>',
    );
  });
});

describe("row open and row actions", () => {
  test("with an href the first cell is a link, kept out of the tab order", async () => {
    const html = await renderLoaded(
      <DataGrid rowHref={(row) => `/things/${row.id}`} />,
    );
    expect(html).toContain(
      '<a class="qg-row-open" href="/things/row-0" tabindex="-1" data-row-open="row-0">',
    );
    expect(html.match(/data-row-open=/g)).toHaveLength(TEST_ROWS.length);
    const unsafe = await renderLoaded(
      <DataGrid rowHref={() => "javascript:alert(1)"} />,
    );
    expect(unsafe).not.toContain("data-row-open");
    expect(unsafe).not.toContain("javascript:");
  });

  test("the open target is the first column the grid renders itself, never a host's own cell", async () => {
    const html = await renderLoaded(
      <DataGrid
        cells={{ id: createLinkCell((_value, row) => `/x/${row.id}`) }}
        rowHref={(row) => `/things/${row.id}`}
      />,
    );
    expect(html).toMatch(
      /data-col="1" data-field="number" data-type="integer"[^>]*><a class="qg-row-open"/,
    );
    expect(html).not.toMatch(/<a [^>]*><a /);
  });

  test("with a callback alone it is a button, and without either the cell is plain", async () => {
    const opened = await renderLoaded(<DataGrid onRowOpen={() => undefined} />);
    expect(opened).toContain('data-row-open="row-0"');
    expect(opened).not.toContain("<a ");
    const plain = await renderLoaded(<DataGrid />);
    expect(plain).not.toContain("data-row-open");
    expect(plain).not.toContain("data-row-actions");
  });

  test("row actions add one trailing cell a row, each trigger named for its row", async () => {
    const html = await renderLoaded(
      <DataGrid
        rowLabel={(row) => String(row.name)}
        rowActions={() => <span>Rename</span>}
      />,
    );
    expect(html.match(/data-row-actions=/g)).toHaveLength(TEST_ROWS.length);
    expect(html).toContain('aria-label="Actions for Name 0"');
    expect(html.match(/qg-header-cell qg-actions-cell/g)).toHaveLength(1);
    expect(html).toContain('role="columnheader" aria-label="Actions"');
    expect(html.match(/data-row-actions="[^"]*" tabindex="0"/g)).toHaveLength(
      1,
    );
  });
});

describe("row reorder", () => {
  const def: BaseGridDef = { ...TEST_GRID_DEF, reorderField: "position" };
  const rows = TEST_ROWS.map((row, at) => ({ ...row, position: at + 1 }));
  const firstCellHandles = (html: string, attribute = "") =>
    html.match(
      new RegExp(`data-col="0"[^>]*><button[^>]*${attribute}[^>]*>`, "g"),
    ) ?? [];

  test("a handle a row, named for the row, that says how, at the start of the first cell", async () => {
    const html = await renderLoaded(
      <DataGrid rowLabel={(row) => String(row.name)} />,
      { def, rows, queryString: "sort=position.asc" },
    );
    expect(firstCellHandles(html, "data-reorder-handle=")).toHaveLength(
      rows.length,
    );
    expect(html).not.toContain("qg-reorder-cell");
    expect(html).not.toContain('role="columnheader" aria-label="Order"');
    expect(html).toContain('aria-label="Reorder Name 0"');
    expect(html).toContain('title="Drag a row by its handle');
    expect(html).not.toContain('aria-disabled="true"');
    expect(firstCellHandles(html, 'tabindex="0"')).toHaveLength(1);
  });

  test("unavailable, every handle is disabled with the reason", async () => {
    const memory = refusing(def, rows, (query) =>
      query.sort.some((sort) => sort.field === "position"),
    );
    const source: DataSource = {
      ...memory,
      capabilities: {
        ...memory.capabilities,
        sortFields: memory.capabilities.sortFields.filter(
          (key) => key !== "position",
        ),
      },
    };
    const html = await renderLoaded(<DataGrid />, { def, source });
    expect(firstCellHandles(html, 'aria-disabled="true"')).toHaveLength(
      rows.length,
    );
    expect(html).toContain('title="This list cannot be put in manual order."');
  });

  test("under another sort every handle looks enabled and switches the sort", async () => {
    const html = await renderLoaded(<DataGrid />, { def, rows });
    expect(html).not.toContain('aria-disabled="true"');
    expect(
      firstCellHandles(html, 'aria-label="Switch to manual order"'),
    ).toHaveLength(rows.length);
    expect(firstCellHandles(html, 'data-reorder-mode="switch"')).toHaveLength(
      rows.length,
    );
    expect(html).not.toContain("data-unavailable");
  });

  test("a grouped grid and a grid with no reorder field have no handles", async () => {
    const plain = await renderLoaded(<DataGrid />);
    expect(plain).not.toContain("data-reorder-handle");
    const grouped = await renderLoaded(<DataGrid />, {
      def,
      rows,
      queryString: "group=status",
    });
    expect(grouped).not.toContain("data-reorder-handle");
  });
});

describe("row numbers", () => {
  test("a # column numbers the rows in view, 1, 2, 3, under a header of its own", async () => {
    const html = await renderLoaded(<DataGrid rowNumbers />);
    expect(html).toContain('aria-label="Row number"');
    expect(html).toContain("<bdi>#</bdi>");
    expect([...(html.match(/data-row-number="\d+"/g) ?? [])]).toEqual(
      TEST_ROWS.map((_, at) => `data-row-number="${at + 1}"`),
    );
  });

  test("without the prop there is no # column", async () => {
    const html = await renderLoaded(<DataGrid />);
    expect(html).not.toContain("data-row-number");
  });
});

describe("ready-made cells", () => {
  const def: BaseGridDef = {
    ...TEST_GRID_DEF,
    fields: TEST_GRID_DEF.fields.map((field) => {
      if (field.key === "status") {
        return {
          ...field,
          render: "badge" as const,
          tones: { open: "success" as const },
        };
      }
      return field;
    }),
  };
  const cells = {
    name: createLinkCell((_value, row) => `/things/${row.id}`),
  };

  test("a badge field renders its label in a badge with the value's tone", async () => {
    const html = await renderLoaded(<DataGrid />, { def });
    expect(html).toContain(
      '<span class="qg-badge" data-tone="success"><bdi>Open</bdi></span>',
    );
    expect(html).toContain(
      '<span class="qg-badge" data-tone="neutral"><bdi>Done</bdi></span>',
    );
  });

  test("a link cell links a safe address and leaves any other as text", async () => {
    const html = await renderLoaded(<DataGrid cells={cells} />, { def });
    expect(html).toContain(
      '<a class="qg-link-cell" href="/things/row-0"><bdi>Name 0</bdi></a>',
    );
    const unsafe = createLinkCell(() => "javascript:alert(1)");
    expect(render(<>{unsafe("x", TEST_ROWS[0])}</>)).toBe("<bdi>x</bdi>");
    expect(
      render(<>{createLinkCell(() => "//evil.test")("x", TEST_ROWS[0])}</>),
    ).toBe("<bdi>x</bdi>");
    expect(
      render(
        <LinkCell href="https://example.com" external>
          Docs
        </LinkCell>,
      ),
    ).toContain('target="_blank" rel="noopener noreferrer"');
    expect(render(<LinkCell href="javascript:alert(1)">Docs</LinkCell>)).toBe(
      "<bdi>Docs</bdi>",
    );
  });

  test("a same-site link never reaches another host through a backslash or a stripped tab or newline", () => {
    for (const href of [
      "/orders/1",
      "/",
      "#top",
      "?page=2",
      "https://example.com",
      "HTTP://example.com",
      "mailto:a@example.com",
      "tel:+27123",
    ]) {
      expect(isSafeHref(href)).toBe(true);
    }
    for (const href of [
      "//evil.test",
      "/\\evil.test",
      "\\\\evil.test",
      "\\/evil.test",
      "/\t/evil.test",
      "/\n/evil.test",
      "/\r/evil.test",
      "https://ok.test/\t",
      " //evil.test",
      "javascript:alert(1)",
      "java\tscript:alert(1)",
      "",
      null,
      undefined,
    ]) {
      expect(isSafeHref(href)).toBe(false);
    }
  });

  test("a list cell shows the first items and counts the rest", () => {
    const html = render(<ListCell items={["a", "b", "c", "d", "e"]} max={2} />);
    expect(html.match(/qg-list-item/g)).toHaveLength(2);
    expect(html).toContain('data-list-more="3"');
    expect(html).toContain("<bdi>+3</bdi>");
    expect(render(<ListCell items={["a"]} />)).not.toContain("qg-list-more");
    expect(render(<BadgeCell label="" />)).toBe("");
  });

  test("a list field renders an array through its options' labels", () => {
    const tags = {
      key: "tags",
      label: "Tags",
      type: "array" as const,
      render: "list" as const,
      options: [{ value: "a", label: "Alpha" }],
    };
    const html = render(
      <FieldCell field={tags} value={["a", "b"]} row={TEST_ROWS[0]} />,
    );
    expect(html).toContain("<bdi>Alpha</bdi>");
    expect(html).toContain("<bdi>b</bdi>");
  });
});

describe("group rows are rows of cells", () => {
  const def: BaseGridDef = { ...TEST_GRID_DEF, totalFields: ["total"] };
  const open = TEST_ROWS.filter((row) => row.status === "open");
  const state: GroupStoreState = {
    status: "idle",
    error: null,
    loaded: true,
    truncated: false,
    groups: [
      {
        key: "open",
        path: ["open"],
        header: {
          value: "open",
          label: null,
          count: open.length,
          sums: { total: 600 },
        },
        children: null,
        truncated: false,
        expanded: true,
        rows: open.slice(0, 1),
        hasNext: false,
        status: "idle",
        error: null,
      },
    ],
  };

  test("a Group column leads, a group row's sum sits in its own column, and a data row's Group cell is empty", async () => {
    const html = await renderLoaded(
      <GroupedModel
        state={state}
        resetKey={state}
        onGroupToggle={() => undefined}
        onGroupLoadMore={() => undefined}
      >
        <DataGrid.Body />
      </GroupedModel>,
      { def, queryString: "group=status" },
    );
    const header = html.indexOf("data-group-header");
    expect(header).toBeGreaterThan(-1);
    expect(html.slice(header, html.indexOf("</div>", header))).toContain(
      "<bdi>Group</bdi>",
    );
    expect(header).toBeLessThan(html.indexOf("data-header="));
    const start = html.indexOf('data-group="open"');
    const end = html.indexOf("data-row=", start);
    const groupRow = html.slice(start, end);
    expect(groupRow).toContain('data-group-cell="open"');
    expect(groupRow).toContain(`(${open.length})`);
    expect(groupRow.match(/data-total-field="total"/g)).toHaveLength(1);
    expect(groupRow).toContain('data-total-sum="600"');
    expect(groupRow).not.toContain('data-total-field="number"');
    expect(groupRow.indexOf('data-group-cell="open"')).toBeLessThan(
      groupRow.indexOf('data-total-field="total"'),
    );
    expect(groupRow).not.toContain("avg");
    const dataRow = html.slice(end);
    expect(dataRow).toMatch(/data-group-cell="" style="[^"]*"><\/div>/);
    expect(dataRow.indexOf('data-group-cell=""')).toBeLessThan(
      dataRow.indexOf('data-field="'),
    );
  });

  test("the group toggle is a plain button: no UI SDK variant, the quiet qg-group-toggle look, and its expanded state", async () => {
    const html = await renderLoaded(
      <GroupedModel
        state={state}
        resetKey={state}
        onGroupToggle={() => undefined}
        onGroupLoadMore={() => undefined}
      >
        <DataGrid.Body />
      </GroupedModel>,
      { def, queryString: "group=status" },
    );
    const at = html.indexOf('data-group-toggle="open"');
    const tag = html.slice(
      html.lastIndexOf("<button", at),
      html.indexOf(">", at),
    );
    expect(tag).toContain('class="qg-group-toggle"');
    expect(tag).toContain('aria-expanded="true"');
    expect(tag).not.toContain("data-variant");
  });

  test("the group's value is drawn with the application's cell for the grouped field, and the toggle keeps the text as its name", async () => {
    const render = (cells?: GridCells) =>
      renderLoaded(
        <GroupedModel
          state={state}
          resetKey={state}
          cells={cells}
          onGroupToggle={() => undefined}
          onGroupLoadMore={() => undefined}
        >
          <DataGrid.Body />
        </GroupedModel>,
        { def, queryString: "group=status" },
      );
    const pill = await render({
      status: (value, row) => (
        <mark data-pill={String(value)} data-row={String(row.status)}>
          Pill
        </mark>
      ),
    });
    expect(pill).toContain('aria-label="Open group"');
    expect(pill).toContain(
      '<bdi class="qg-group-label" data-group-value="open"><mark data-pill="open" data-row="open">Pill</mark></bdi>',
    );
    const toggle = pill.slice(
      pill.indexOf("<button", pill.indexOf('data-group-cell="open"')),
      pill.indexOf("</button>", pill.indexOf('data-group-cell="open"')),
    );
    expect(toggle).not.toContain("data-pill");
    expect(pill).toContain('data-group-count="open">(3)</bdi>');
    const text = await render({ region: () => <mark>Region</mark> });
    expect(text).toContain('<bdi class="qg-group-label">Open</bdi>');
  });
});
