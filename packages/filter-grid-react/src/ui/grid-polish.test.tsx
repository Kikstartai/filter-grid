import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AddFilterMenu,
  resolveShownFilters,
  toggleShownFilter,
} from "./add-filter-menu.tsx";
import { isTruncated } from "./cell-tooltip.tsx";
import { DataGrid } from "./data-grid.tsx";
import { TEST_FIELDS } from "./fields.fixture.ts";
import { renderLoaded } from "./grid.fixture.tsx";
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
            parked: false,
            required: false,
            initialValues: [],
          },
        },
      }),
    ).toEqual(["unpin", "filter"]);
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

describe("the add filter menu", () => {
  test("an active filter forces its control, after the chosen ones", () => {
    expect(
      resolveShownFilters(["a", "b", "c"], ["b"], ["c", "b", "x"]),
    ).toEqual(["b", "c"]);
  });

  test("a field no longer allowed drops out", () => {
    expect(resolveShownFilters(["a"], ["a", "gone"], [])).toEqual(["a"]);
  });

  test("checking appends a field and unchecking removes it", () => {
    expect(toggleShownFilter(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleShownFilter(["a", "b"], "a", false)).toEqual(["b"]);
  });

  test("it renders its trigger only when a field can be filtered", () => {
    expect(
      renderToStaticMarkup(
        <AddFilterMenu fields={[]} shown={[]} onShownChange={noop} />,
      ),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <AddFilterMenu
          fields={[{ key: "a", label: "A" }]}
          shown={[]}
          onShownChange={noop}
        />,
      ),
    ).toContain("Add filter");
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
