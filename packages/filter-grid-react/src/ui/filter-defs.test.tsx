import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BaseGridDef, FilterDef, SortDef } from "@kikstart/filter-grid";

import { NO_PERSISTENCE } from "../components/column-state.ts";
import { TEST_GRID_DEF, TEST_ROWS } from "../components/fields.fixture.ts";
import {
  useFilterGridState,
  type FilterGridState,
} from "../react/filter-grid-context.tsx";
import { StaticFilterGridProvider } from "../react/filter-grid-provider.tsx";
import { DataGrid } from "./data-grid.tsx";
import { FilterBar, FilterSidebar, SortControl } from "./filters.tsx";

const MARKED: BaseGridDef = {
  ...TEST_GRID_DEF,
  fields: TEST_GRID_DEF.fields.map((field) => ({
    ...field,
    sortable: field.key === "total",
    filterable: field.key === "status",
  })),
};

interface Setup {
  filters?: FilterDef[];
  sorts?: SortDef[];
  def?: BaseGridDef;
  query?: string;
}

function render(element: ReactElement, setup: Setup = {}): string {
  return renderToStaticMarkup(
    <StaticFilterGridProvider
      def={setup.def ?? TEST_GRID_DEF}
      rows={TEST_ROWS}
      filters={setup.filters}
      sorts={setup.sorts}
      queryString={setup.query ?? ""}
      columnPersistence={NO_PERSISTENCE}
    >
      {element}
    </StaticFilterGridProvider>,
  );
}

function listShown(html: string): string[] {
  return [...html.matchAll(/data-field="([a-z_]+)"/g)].map((match) => match[1]);
}

describe("filter defs at the provider", () => {
  const FILTERS: FilterDef[] = [
    { name: "status", type: "choice", label: "State" },
    { name: "region", type: "choice", label: "Area", initialHidden: true },
    { name: "total", type: "number", label: "Amount", operator: "between" },
  ];

  test("the bar shows the defs that are not parked, in order, under their own labels", () => {
    const html = render(<FilterBar />, { filters: FILTERS });
    expect(listShown(html).filter((key) => key !== "search")).toEqual([
      "status",
      "total",
      "combine",
      "group",
    ]);
    expect(html).toContain(">State<");
    expect(html).toContain(">Amount<");
    expect(html).not.toContain(">Area<");
    expect(html).toContain('data-part="add-filter-trigger"');
  });

  test("the sidebar composes from the same defs", () => {
    const html = render(<FilterSidebar />, { filters: FILTERS });
    expect(html).toContain('data-part="filter-sidebar-trigger"');
  });

  test("a parked filter with a value shows its control", () => {
    const html = render(<FilterBar />, {
      filters: FILTERS,
      query: "f.region.any_of=north",
    });
    expect(listShown(html)).toContain("region");
    expect(html).toContain(">Area<");
  });

  test("a fixed operator drops the operator select and keeps the value editor", () => {
    const html = render(<FilterBar />, { filters: FILTERS });
    expect(html).not.toContain('data-filter="total.op"');
    expect(html).toContain('data-filter="total.min"');
    expect(html).toContain('data-filter="status.op"');
  });

  test("a combobox control searches a field with options, a select lists one", () => {
    const combobox = render(<FilterBar />, {
      filters: [
        { name: "status", type: "choice", label: "State", control: "combobox" },
      ],
    });
    expect(combobox).toMatch(
      /data-filter="status"[^>]*data-slot="combobox-input"/,
    );
    const select = render(<FilterBar />, {
      filters: [{ name: "status", type: "choice", label: "State" }],
    });
    expect(select).toMatch(
      /data-filter="status"[^>]*data-slot="select-trigger"/,
    );
  });

  test("items replace the field's options", () => {
    const html = render(<FilterBar />, {
      filters: [
        {
          name: "status",
          type: "choice",
          label: "State",
          items: [{ value: "open", label: "Still open" }],
        },
      ],
      query: "f.status.any_of=open",
    });
    expect(html).toContain("Still open");
  });

  test("a required filter always shows, and its item in Add filter cannot be unchecked", () => {
    const html = render(<FilterBar />, {
      filters: [
        {
          name: "region",
          type: "choice",
          label: "Area",
          initialHidden: true,
          required: true,
          initialValues: ["north"],
        },
      ],
    });
    expect(listShown(html)).toContain("region");
  });

  test("without filter defs, the filterable fields are the filters", () => {
    const html = render(<FilterBar />, { def: MARKED });
    expect(listShown(html).filter((key) => key !== "search")).toEqual([
      "status",
      "combine",
      "sort",
      "group",
    ]);
  });
});

describe("sort defs at the provider", () => {
  test("the sort control lists the defs by their labels and words the direction by type", () => {
    const html = render(<SortControl />, {
      sorts: [
        { name: "created_at", label: "Created on", type: "date" },
        { name: "total", label: "Amount", type: "number" },
      ],
    });
    expect(html).toContain("Created on");
    expect(html).toContain('aria-label="Newest first"');
  });

  test("with no sort defs and no sortable field there is no sort control", () => {
    expect(render(<SortControl />)).toBe("");
  });
});

describe("a field's sortable and filterable", () => {
  test("only a sortable field's header sorts", () => {
    const html = render(<DataGrid />, { def: MARKED });
    expect(html).toMatch(/data-header-sort="total"/);
    expect(html).not.toMatch(/data-header-sort="name"/);
    expect(html).not.toMatch(/data-header-sort="number"/);
  });
});

describe("a required filter at the provider", () => {
  test("is in the query from the start, and Reset or a cleared chip puts it back", () => {
    const captured: FilterGridState[] = [];
    function Capture() {
      captured.push(useFilterGridState());
      return null;
    }
    renderToStaticMarkup(
      <StaticFilterGridProvider
        def={TEST_GRID_DEF}
        rows={TEST_ROWS}
        filters={[
          {
            name: "region",
            type: "choice",
            label: "Area",
            required: true,
            initialValues: ["north"],
          },
        ]}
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
      { field: "region", op: "any_of", values: ["north"] },
    ]);
    query.dispatch({ type: "reset" });
    expect(region()).toEqual([
      { field: "region", op: "any_of", values: ["north"] },
    ]);
    query.dispatch({ type: "removeFilter", field: "region" });
    expect(region()).toHaveLength(1);
  });
});
