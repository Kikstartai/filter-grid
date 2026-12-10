import { createStillUrl } from "./grid.fixture.tsx";
import { readGridQuery, NO_STORAGE } from "@kikstart/filter-grid";
import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BaseGridDef, FilterDef } from "@kikstart/filter-grid";

import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import {
  useFilterGridState,
  type FilterGridState,
} from "../provider/filter-grid-context.tsx";
import { FilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { FilterBar } from "./filter-bar.tsx";
import { FilterPills } from "./filter-pills.tsx";
import {
  FilterSidebar,
  FilterSidebarHeader,
  FilterSidebarLayout,
  FilterSidebarSections,
} from "./filter-sidebar.tsx";
import { renderGrid } from "./grid.fixture.tsx";
import { GroupMenu, SortMenu } from "./sort-menu.tsx";

function withFilters(filters: (string | FilterDef)[]): BaseGridDef {
  return { ...TEST_GRID_DEF, filters };
}

const SORTABLE: BaseGridDef = {
  ...TEST_GRID_DEF,
  sorts: ["created_at", "total"],
  filters: ["status"],
};

// The grid's own layout script is left out, so a part that draws nothing renders as empty.
function render(element: ReactElement, def: BaseGridDef, query = ""): string {
  return renderToStaticMarkup(
    <FilterGridProvider
      url={createStillUrl()}
      storage={NO_STORAGE}
      def={def}
      rows={TEST_ROWS}
      initialState={{ query: readGridQuery(def, query) }}
    >
      {element}
    </FilterGridProvider>,
  ).replace(/<script data-filter-grid=[^]*?<\/script>/, "");
}

function listShown(html: string): string[] {
  return [...html.matchAll(/data-field="([a-z_]+)"/g)].map((match) => match[1]);
}

function listPills(html: string): string[] {
  return [...html.matchAll(/data-pill-field="([a-z_]+)"/g)].map(
    (match) => match[1],
  );
}

const SIDEBAR = (
  <FilterSidebar>
    <FilterSidebarLayout>{null}</FilterSidebarLayout>
  </FilterSidebar>
);

describe("the def's filters", () => {
  const DEF = withFilters([
    { field: "status", label: "State", shown: true },
    { field: "region", label: "Area" },
    { field: "total", label: "Amount", operator: "between", shown: true },
  ]);

  test("the pill bar shows the filters the def marks shown, in order, under their own labels", () => {
    const html = render(<FilterPills />, DEF);
    expect(listPills(html)).toEqual(["status", "total"]);
    expect(html).toContain(">State<");
    expect(html).toContain(">Amount<");
    expect(html).not.toContain(">Area<");
    expect(html).toContain('data-part="add-filter-trigger"');
  });

  test("the toolbar holds the search, the Sort button and the Group button, and no filter", () => {
    const html = render(<FilterBar />, { ...DEF, groups: ["status"] });
    expect(html).toContain('data-part="sort-button"');
    expect(html).toContain('data-part="group-button"');
    expect(listPills(html)).toEqual([]);
  });

  test("a field missing from the list is no filter, even from the URL", () => {
    const html = render(SIDEBAR, DEF, "f.name.contains=x");
    expect(listShown(html)).not.toContain("name");
    expect(
      listPills(render(<FilterPills />, DEF, "f.name.contains=x")),
    ).not.toContain("name");
  });

  test("a fixed operator, or a choice's one, drops the operator menu and keeps the value editor", () => {
    const html = render(SIDEBAR, DEF);
    expect(html).not.toContain('data-filter="total.op"');
    expect(html).toContain('data-filter="total.min"');
    expect(html).not.toContain('data-filter="status.op"');
  });

  test("a combobox control searches a field with options, and otherwise a checkbox list shows them", () => {
    const combobox = render(
      SIDEBAR,
      withFilters([{ field: "status", control: "combobox", shown: true }]),
    );
    expect(combobox).toMatch(
      /data-filter="status"[^>]*data-slot="combobox-input"/,
    );
    const list = render(
      SIDEBAR,
      withFilters([{ field: "status", shown: true }]),
    );
    expect(list).toMatch(/class="fg-choice-list"[^>]*data-filter="status"/);
    expect(list).toContain('data-option="open"');
  });

  test("a required filter always shows, even when the def does not mark it shown", () => {
    const html = render(
      <FilterPills />,
      withFilters([
        {
          field: "region",
          required: true,
          initialValues: ["north"],
        },
      ]),
    );
    expect(listPills(html)).toContain("region");
    expect(html).not.toContain('data-pill-remove="region"');
  });
});

describe("the def's sorts", () => {
  test("with no sorts there is no Sort button", () => {
    const plain = { ...TEST_GRID_DEF, sorts: [] };
    expect(render(<SortMenu />, plain)).toBe("");
  });
});

describe("a required filter in the def", () => {
  test("is in the query from the start, and Reset or a cleared chip puts it back", () => {
    const captured: FilterGridState[] = [];
    function Capture() {
      captured.push(useFilterGridState());
      return null;
    }
    renderToStaticMarkup(
      <FilterGridProvider
        url={createStillUrl()}
        storage={NO_STORAGE}
        def={withFilters([
          { field: "region", required: true, initialValues: ["north"] },
        ])}
        rows={TEST_ROWS}
      >
        <Capture />
      </FilterGridProvider>,
    );
    const { query } = captured[0];
    const region = () =>
      query.getQuery().filters.filter((filter) => filter.field === "region");
    expect(region()).toEqual([
      { field: "region", op: "in", values: ["north"] },
    ]);
    query.dispatch({ type: "reset" });
    expect(region()).toEqual([
      { field: "region", op: "in", values: ["north"] },
    ]);
    query.dispatch({ type: "removeFilter", field: "region" });
    expect(region()).toHaveLength(1);
  });

  test("Clear all is absent while the required filter holds its initial values, and offered once it moves", () => {
    const def = withFilters([
      { field: "region", required: true, initialValues: ["north"] },
    ]);
    expect(render(<FilterPills />, def)).not.toContain("data-pills-clear");
    expect(render(<FilterPills />, def, "f.region.in=south")).toContain(
      "data-pills-clear",
    );
  });
});

describe("the filter bar's parts", () => {
  test("with no children it draws the search, Sort and Group", () => {
    const html = render(<FilterBar />, SORTABLE);
    expect(html).toContain('data-filter="search"');
    expect(html).toContain('data-part="sort-button"');
    expect(html).toContain('data-part="group-button"');
  });

  test("children that render nothing leave the defaults in place", () => {
    const html = render(
      <FilterBar>
        {false}
        {null}
      </FilterBar>,
      SORTABLE,
    );
    expect(html).toContain('data-filter="search"');
    expect(html).toContain('data-part="sort-button"');
    const sidebar = render(
      <FilterSidebar>
        <FilterSidebarLayout panel={false}>{null}</FilterSidebarLayout>
      </FilterSidebar>,
      withFilters([{ field: "status", shown: true }]),
    );
    expect(sidebar).toContain('data-section="status"');
  });

  test("with children it draws only them, in their order, in the same labelled group", () => {
    const html = render(
      <FilterBar>
        <GroupMenu />
        <span data-tool>Tool</span>
      </FilterBar>,
      SORTABLE,
    );
    expect(html).toContain('role="group" aria-label="Filters"');
    expect(html).not.toContain('data-filter="search"');
    expect(html).not.toContain('data-part="sort-button"');
    expect(html.indexOf('data-part="group-button"')).toBeLessThan(
      html.indexOf("data-tool"),
    );
  });
});

describe("the filter sidebar's panel", () => {
  const listSections = (html: string) =>
    [...html.matchAll(/data-section="([a-z_]+)"/g)].map((m) => m[1]);

  test("an application's panel fills the sidebar, composed from the exported header and sections", () => {
    const html = render(
      <FilterSidebar>
        <FilterSidebarLayout
          panel={
            <>
              <p data-panel-intro>Narrow the list</p>
              <FilterSidebarSections />
              <FilterSidebarHeader />
            </>
          }
        >
          {null}
        </FilterSidebarLayout>
      </FilterSidebar>,
      withFilters([
        { field: "status", shown: true },
        { field: "total", shown: true },
      ]),
    );
    expect(html).toContain('data-part="filter-sidebar"');
    expect(html).toContain("data-panel-intro");
    expect(listSections(html)).toEqual(["status", "total"]);
    expect(html.indexOf('data-section="total"')).toBeLessThan(
      html.indexOf('class="fg-sidebar-head"'),
    );
  });

  test("a panel without the parts draws only what it holds", () => {
    const html = render(
      <FilterSidebar>
        <FilterSidebarLayout panel={<p data-panel-only>Only</p>}>
          {null}
        </FilterSidebarLayout>
      </FilterSidebar>,
      withFilters([{ field: "status", shown: true }]),
    );
    expect(html).toContain("data-panel-only");
    expect(listSections(html)).toEqual([]);
    expect(html).not.toContain("fg-sidebar-head");
  });

  test("the parts draw nothing outside the sidebar", () => {
    const html = render(
      <>
        <FilterSidebarHeader />
        <FilterSidebarSections />
      </>,
      withFilters([{ field: "status", shown: true }]),
    );
    expect(html).toBe("");
  });

  test("the edit lock reaches the parts inside an application's panel", () => {
    const html = renderGrid(
      <FilterSidebar>
        <FilterSidebarLayout
          panel={
            <>
              <FilterSidebarHeader />
              <FilterSidebarSections />
            </>
          }
        >
          {null}
        </FilterSidebarLayout>
      </FilterSidebar>,
      { queryString: "edit=1", editable: ["name"] },
    );
    expect(html).toContain("data-field-reason");
    expect(html).toContain(
      'aria-description="Leave Edit mode to change this."',
    );
  });
});
