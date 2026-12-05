import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BaseGridDef, FilterEntry } from "@kikstart/filter-grid";

import { NO_PERSISTENCE } from "@kikstart/filter-grid";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import {
  useFilterGridState,
  type FilterGridState,
} from "../provider/filter-grid-context.tsx";
import { StaticFilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { DataGrid } from "./data-grid.tsx";
import { FilterBar, SortControl } from "./filter-bar.tsx";
import { FilterSidebar } from "./filter-sidebar.tsx";

function withFilters(filters: FilterEntry[]): BaseGridDef {
  return { ...TEST_GRID_DEF, filters };
}

const SORTABLE: BaseGridDef = {
  ...TEST_GRID_DEF,
  fields: TEST_GRID_DEF.fields.map((field) => ({
    ...field,
    sortable: field.key === "total" || field.key === "created_at",
  })),
  filters: ["status"],
};

function render(element: ReactElement, def: BaseGridDef, query = ""): string {
  return renderToStaticMarkup(
    <StaticFilterGridProvider
      def={def}
      rows={TEST_ROWS}
      queryString={query}
      columnPersistence={NO_PERSISTENCE}
    >
      {element}
    </StaticFilterGridProvider>,
  );
}

function listShown(html: string): string[] {
  return [...html.matchAll(/data-field="([a-z_]+)"/g)].map((match) => match[1]);
}

describe("the def's filters", () => {
  const DEF = withFilters([
    { field: "status", label: "State" },
    { field: "region", label: "Area", parked: true },
    { field: "total", label: "Amount", operator: "between" },
  ]);

  test("the bar shows the filters that are not parked, in order, under their own labels", () => {
    const html = render(<FilterBar />, DEF);
    expect(listShown(html).filter((key) => key !== "search")).toEqual([
      "status",
      "total",
      "combine",
      "sort",
      "group",
    ]);
    expect(html).toContain(">State<");
    expect(html).toContain(">Amount<");
    expect(html).not.toContain(">Area<");
    expect(html).toContain('data-part="add-filter-trigger"');
  });

  test("the sidebar composes from the same list", () => {
    const html = render(<FilterSidebar />, DEF);
    expect(html).toContain('data-part="filter-sidebar-trigger"');
  });

  test("a parked filter with a value shows its control", () => {
    const html = render(<FilterBar />, DEF, "f.region.in=north");
    expect(listShown(html)).toContain("region");
    expect(html).toContain(">Area<");
  });

  test("a bare key takes the field's label", () => {
    const html = render(<FilterBar />, withFilters(["region"]));
    expect(html).toContain(">Region<");
  });

  test("a field missing from the list is no filter, even from the URL", () => {
    const html = render(<FilterBar />, DEF, "f.name.contains=x");
    expect(listShown(html)).not.toContain("name");
  });

  test("a fixed operator drops the operator select and keeps the value editor", () => {
    const html = render(<FilterBar />, DEF);
    expect(html).not.toContain('data-filter="total.op"');
    expect(html).toContain('data-filter="total.min"');
    expect(html).toContain('data-filter="status.op"');
  });

  test("a combobox control searches a field with options, a select lists one", () => {
    const combobox = render(
      <FilterBar />,
      withFilters([{ field: "status", control: "combobox" }]),
    );
    expect(combobox).toMatch(
      /data-filter="status"[^>]*data-slot="combobox-input"/,
    );
    const select = render(<FilterBar />, withFilters(["status"]));
    expect(select).toMatch(
      /data-filter="status"[^>]*data-slot="select-trigger"/,
    );
  });

  test("a required filter always shows, even parked", () => {
    const html = render(
      <FilterBar />,
      withFilters([
        {
          field: "region",
          parked: true,
          required: true,
          initialValues: ["north"],
        },
      ]),
    );
    expect(listShown(html)).toContain("region");
  });
});

describe("a field's sortable", () => {
  test("the sort control lists the sortable fields in field order and words the direction by type", () => {
    const html = render(<SortControl />, SORTABLE);
    expect(html).toContain("Created");
    expect(html).toContain('aria-label="Newest first"');
  });

  test("with no sortable field there is no sort control", () => {
    const plain = {
      ...TEST_GRID_DEF,
      fields: TEST_GRID_DEF.fields.map((field) => ({
        ...field,
        sortable: false,
      })),
    };
    expect(render(<SortControl />, plain)).toBe("");
  });

  test("only a sortable field's header sorts", () => {
    const html = render(<DataGrid />, SORTABLE);
    expect(html).toMatch(/data-header-sort="total"/);
    expect(html).not.toMatch(/data-header-sort="name"/);
    expect(html).not.toMatch(/data-header-sort="number"/);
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
      <StaticFilterGridProvider
        def={withFilters([
          { field: "region", required: true, initialValues: ["north"] },
        ])}
        rows={TEST_ROWS}
        queryString=""
        columnPersistence={NO_PERSISTENCE}
      >
        <Capture />
      </StaticFilterGridProvider>,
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
});
