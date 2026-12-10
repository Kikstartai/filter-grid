import { createStillUrl } from "./grid.fixture.tsx";
import { readGridQuery, NO_STORAGE } from "@kikstart/filter-grid";
import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { EditableDataGrid } from "../edit/editable-data-grid.tsx";
import { FilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { ColumnsMenu } from "./columns-menu.tsx";
import { DataGrid } from "./data-grid.tsx";
import { FilterBar } from "./filter-bar.tsx";
import { FilterPills } from "./filter-pills.tsx";
import {
  FilterSidebar,
  FilterSidebarLayout,
  FilterSidebarToggle,
} from "./filter-sidebar.tsx";

const DEF = TEST_GRID_DEF;

function render(
  element: ReactElement,
  queryString = "",
  filters: string[] = DEF.fields.map((field) => field.key),
): string {
  const def = {
    ...DEF,
    filters: filters.map((field) => ({ field, shown: true })),
  };
  return renderToStaticMarkup(
    <FilterGridProvider
      url={createStillUrl()}
      storage={NO_STORAGE}
      def={def}
      rows={TEST_ROWS}
      editable={["name"]}
      initialState={{ query: readGridQuery(def, queryString) }}
    >
      {element}
    </FilterGridProvider>,
  );
}

describe("the bound DataGrid", () => {
  test("its parts compose, with the columns menu mounted outside the grid", () => {
    const html = render(
      <>
        <ColumnsMenu />
        <DataGrid.Root>
          <DataGrid.Body />
        </DataGrid.Root>
      </>,
    );
    expect(html).not.toContain("fg-grid-toolbar");
    expect(html).toContain('data-part="grid-scroller"');
    expect(html.match(/columns-menu-trigger/g)).toHaveLength(1);
  });
});

const SIDEBAR = (
  <FilterSidebar>
    <FilterSidebarLayout>{null}</FilterSidebarLayout>
  </FilterSidebar>
);

function listShown(html: string): string[] {
  return [...html.matchAll(/data-field="([a-z_]+)"/g)].map((match) => match[1]);
}

describe("the bound filter containers", () => {
  test("FilterBar holds the search, the Sort and Group buttons, or only its children when given any", () => {
    const html = render(<FilterBar />);
    expect(html).toContain('data-field="search"');
    expect(html).toContain('data-part="sort-button"');
    expect(html).toContain('data-part="group-button"');
    expect(html).not.toContain('data-field="status"');
    const given = render(
      <FilterBar>
        <span data-extra />
      </FilterBar>,
    );
    expect(given).toContain("data-extra");
    expect(given).not.toContain('data-field="search"');
  });

  test("the def's filters pick what the sidebar shows, in that order", () => {
    expect(listShown(render(SIDEBAR, "", ["region", "status"]))).toEqual([
      "region",
      "status",
    ]);
    const withText = render(SIDEBAR, "", ["region", "note"]);
    expect(withText).toMatch(/data-field="note" data-type="text"/);
    expect(withText).toContain("Note");
  });

  test("a field the def's filters leave out is no filter, even from the URL", () => {
    const html = render(SIDEBAR, "f.status.in=open", ["region"]);
    expect(listShown(html)).toEqual(["region"]);
  });

  test("a def listing every field shows a filter for every field", () => {
    const html = render(SIDEBAR);
    for (const field of DEF.fields) {
      expect(html).toContain(`data-field="${field.key}"`);
    }
  });

  test("the sidebar's toggle counts the active filters, in a plural", () => {
    const one = render(
      <FilterSidebar>
        <FilterSidebarToggle />
      </FilterSidebar>,
      "f.status.in=open",
    );
    expect(one).toContain('aria-description="Filters, 1 active"');
    expect(one).toContain('data-sidebar-active="1"');
    const two = render(
      <FilterSidebar>
        <FilterSidebarToggle />
      </FilterSidebar>,
      "f.status.in=open&f.region.in=north",
    );
    expect(two).toContain('aria-description="Filters, 2 active"');
    const none = render(
      <FilterSidebar>
        <FilterSidebarToggle />
      </FilterSidebar>,
      "",
    );
    expect(none).not.toContain("data-sidebar-active");
  });
});

describe("the narrowed-set controls, bound", () => {
  test("the URL sets them and the pills word them", () => {
    const html = render(
      <>
        {SIDEBAR}
        <FilterPills activeOnly />
      </>,
      "f.status.in=open&f.total.gte=100&f.note.contains=gift&match=any",
    );
    expect(html).toMatch(/data-combine="or"[^>]*aria-checked="true"/);
    expect(html).toContain('value="gift"');
    expect(html).toContain("Note: contains “gift”");
    expect(html).toContain("Total: greater or equal");
  });

  test("Match any alone keeps Clear all and the combine toggle", () => {
    const html = render(<FilterPills activeOnly />, "match=any");
    expect(html).toContain("data-pills-clear");
    expect(html).toContain('data-field="combine"');
  });
});

describe("grouping, bound", () => {
  test("a grouped grid mounts with no rows of its own before the headers load", () => {
    const html = render(<DataGrid />, "group=status");
    expect(html).toContain('data-part="grid-scroller"');
    expect(html).toContain('data-feed-state="loading"');
    expect(html).not.toContain("data-row-id");
  });
});

describe("the controls in Edit mode", () => {
  test("?edit on a grid with no editable fields opens no Edit mode and locks nothing", () => {
    const html = renderToStaticMarkup(
      <FilterGridProvider
        url={createStillUrl()}
        storage={NO_STORAGE}
        def={DEF}
        rows={TEST_ROWS}
        initialState={{ query: readGridQuery(DEF, "f.status.in=open&edit=1") }}
      >
        <FilterPills />
        <EditableDataGrid />
      </FilterGridProvider>,
    );
    expect(html).not.toContain("Leave Edit mode to change this.");
    expect(html).not.toMatch(/<button[^>]*data-pill-remove[^>]*disabled/);
    expect(html).not.toContain("data-edit-start");
    expect(html).toContain('data-part="grid-scroller"');
  });
});
