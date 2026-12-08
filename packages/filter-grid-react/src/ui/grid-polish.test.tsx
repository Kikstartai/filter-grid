import { describe, expect, test } from "bun:test";

import { isTruncated } from "./cell-tooltip.tsx";
import { DataGrid } from "./data-grid.tsx";
import { TEST_FIELDS } from "./fields.fixture.ts";
import { FilterPills } from "./filter-pills.tsx";
import { renderGrid, renderLoaded } from "./grid.fixture.tsx";
import { TEST_GRID_DEF } from "./fields.fixture.ts";
import type { HeaderControls } from "./grid-header.tsx";
import { listHeaderMenuItems } from "./header-menu.tsx";

const noop = () => undefined;
const BASE: HeaderControls = { onResize: noop, onReorder: noop };

function actions(key: string, pinned: boolean, controls: HeaderControls) {
  return listHeaderMenuItems(key, pinned, controls).map((item) => item.action);
}

describe("the header menu items", () => {
  test("a sortable column lists both directions, pin and hide", () => {
    expect(
      actions("total", false, {
        ...BASE,
        sortableFields: ["total"],
        onSortChange: noop,
        onPin: noop,
        onHide: noop,
      }),
    ).toEqual(["sort-asc", "sort-desc", "pin", "hide"]);
  });

  test("an unavailable sort is listed disabled, with its reason", () => {
    const items = listHeaderMenuItems("name", false, {
      ...BASE,
      sortableFields: [],
      sortReasons: { name: "No index sorts by Name." },
      onSortChange: noop,
    });
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.disabled).toBe(true);
      expect(item.reason).toBe("No index sorts by Name.");
    }
  });

  test("a column with no sort and no reason lists no sort", () => {
    expect(actions("name", false, { ...BASE, onSortChange: noop })).toEqual([]);
  });

  test("a then-by column can be added, and once added removed", () => {
    const controls: HeaderControls = {
      ...BASE,
      sorts: [{ field: "total", direction: "desc" }],
      addableSortFields: ["number"],
      onSortAdd: noop,
      onSortRemove: noop,
    };
    expect(actions("number", false, controls)).toEqual(["sort-add"]);
    expect(
      actions("number", false, {
        ...controls,
        sorts: [
          { field: "total", direction: "desc" },
          { field: "number", direction: "desc" },
        ],
      }),
    ).toEqual(["sort-remove"]);
  });

  test("a pinned column lists unpin, and a header filter lists filter", () => {
    expect(
      actions("status", true, {
        ...BASE,
        onPin: noop,
        filters: {
          status: {
            field: "status",
            label: "Status",
            shown: false,
            periods: [],
            required: false,
            initialValues: [],
          },
        },
      }),
    ).toEqual(["filter", "unpin"]);
  });

  test("the grid renders one menu button per column, labelled per column", async () => {
    const html = await renderLoaded(<DataGrid />);
    expect(html).toContain('aria-label="Total options"');
    expect(html.match(/data-header-menu="/g)?.length).toBe(
      TEST_FIELDS.filter((field) => !field.hidden).length,
    );
    expect(html).not.toContain("data-header-filter");
  });
});

describe("the header menu order", () => {
  test("sorts, then the filter, then grouping, then the column", () => {
    expect(
      actions("status", false, {
        ...BASE,
        sorts: [{ field: "total", direction: "desc" }],
        sortableFields: ["status"],
        addableSortFields: ["status"],
        onSortChange: noop,
        onSortAdd: noop,
        onSortRemove: noop,
        filters: {
          status: {
            field: "status",
            label: "Status",
            shown: false,
            periods: [],
            required: false,
            initialValues: [],
          },
        },
        activeFilters: ["status"],
        onFilterClear: noop,
        groupFields: ["status"],
        onGroup: noop,
        onPin: noop,
        onHide: noop,
      }),
    ).toEqual([
      "sort-asc",
      "sort-desc",
      "sort-add",
      "filter",
      "filter-clear",
      "group",
      "pin",
      "hide",
    ]);
  });

  test("Clear filter only while the column is filtered, and Group by only for a group field", () => {
    expect(
      actions("name", false, {
        ...BASE,
        activeFilters: ["status"],
        onFilterClear: noop,
        groupFields: ["status"],
        onGroup: noop,
      }),
    ).toEqual([]);
  });

  test("in Edit mode Clear filter is offered but unavailable, with the reason", () => {
    const [clear] = listHeaderMenuItems("status", false, {
      ...BASE,
      activeFilters: ["status"],
      filterClearReason: "Leave Edit mode to change this.",
      onFilterClear: noop,
    });
    expect(clear).toEqual({
      action: "filter-clear",
      disabled: true,
      reason: "Leave Edit mode to change this.",
      group: "filter",
    });
  });

  test("a filtered column shows its filter icon in the header", async () => {
    const html = await renderLoaded(<DataGrid />, {
      queryString: "f.status.in=open",
    });
    expect(html.match(/data-header-filter="/g)?.length).toBe(1);
    expect(html).toContain('data-header-filter="status"');
  });
});

describe("the add filter menu", () => {
  test("its trigger shows only while a filter is hidden", () => {
    const hidden = {
      ...TEST_GRID_DEF,
      filters: [{ field: "status", shown: true }, "region"],
    };
    expect(renderGrid(<FilterPills />, { def: hidden })).toContain(
      'data-part="add-filter-trigger"',
    );
    expect(
      renderGrid(<FilterPills />, {
        def: { ...TEST_GRID_DEF, filters: [{ field: "status", shown: true }] },
      }),
    ).not.toContain('data-part="add-filter-trigger"');
    const quiet = renderGrid(<FilterPills />, {
      def: { ...TEST_GRID_DEF, filters: ["status", "region"] },
    });
    expect(quiet).toContain('data-part="add-filter-trigger"');
    expect(quiet).not.toContain("data-pill-field=");
  });

  test("the active-only pill bar shows only active filters, and nothing while none is", () => {
    expect(renderGrid(<FilterPills activeOnly />)).toBe("");
    const html = renderGrid(<FilterPills activeOnly />, {
      queryString: "f.status.in=open",
    });
    expect(html.match(/data-pill-field="/g)?.length).toBe(1);
    expect(html).toContain("data-pills-clear");
    expect(html).not.toContain('data-part="add-filter-trigger"');
  });
});

describe("the cell tooltip", () => {
  test("a cell is cut off only when its content is wider than its box", () => {
    const box = (scrollWidth: number, clientWidth: number) =>
      ({ scrollWidth, clientWidth }) as Element;
    expect(isTruncated(box(120, 100))).toBe(true);
    expect(isTruncated(box(101, 100))).toBe(false);
    expect(isTruncated(box(80, 100))).toBe(false);
  });
});
