import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NO_PERSISTENCE } from "@kikstart/filter-grid";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { EditableDataGrid } from "../edit/editable-data-grid.tsx";
import { StaticFilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { ColumnsMenu } from "./columns-menu.tsx";
import { DataGrid } from "./data-grid.tsx";
import { FilterBar } from "./filter-bar.tsx";
import { FilterPills } from "./filter-pills.tsx";
import {
  FilterSidebar,
  FilterSidebarLayout,
  FilterSidebarToggle,
} from "./filter-sidebar.tsx";
import { FacetPanel } from "./facet-panel.tsx";
import { LayoutSwitch } from "./layout-switch.tsx";

const DEF = TEST_GRID_DEF;

function render(
  element: ReactElement,
  queryString = "",
  filters: string[] = DEF.fields.map((field) => field.key),
): string {
  return renderToStaticMarkup(
    <StaticFilterGridProvider
      def={{ ...DEF, filters }}
      rows={TEST_ROWS}
      editable={["name"]}
      queryString={queryString}
      columnPersistence={NO_PERSISTENCE}
    >
      {element}
    </StaticFilterGridProvider>,
  );
}

describe("the bound DataGrid", () => {
  test("the default composition has the toolbar and the body", () => {
    const html = render(<DataGrid />);
    expect(html).toContain('data-part="grid-status"');
    expect(html).toContain('data-part="grid-scroller"');
  });

  test("its parts compose, with the columns menu mounted outside the grid", () => {
    const html = render(
      <>
        <ColumnsMenu />
        <DataGrid.Root>
          <DataGrid.Body />
        </DataGrid.Root>
      </>,
    );
    expect(html).not.toContain("qg-grid-toolbar");
    expect(html).toContain('data-part="grid-scroller"');
    expect(html.match(/columns-menu-trigger/g)).toHaveLength(1);
  });
});

describe("the bound FacetPanel", () => {
  test("it shows no count before the facet counts have loaded", () => {
    const html = render(<FacetPanel field="status" />);
    expect(html).toContain('data-facet="open"');
    expect(html.match(/data-facet-count="true"><\/bdi>/g)).toHaveLength(3);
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

describe("an exclusion and a preset, bound", () => {
  const QUERY = "f.status.none_of=open&f.created_at.in_period=last-7-days";

  test("the pills word the intent the URL holds", () => {
    const html = render(<FilterPills activeOnly />, QUERY);
    expect(html).toContain("Status: none of Open");
    expect(html).toContain("Created: Last 7 days");
  });

  test("the operator menu shows none of, and the period its preset", () => {
    const html = render(SIDEBAR, QUERY, ["status", "created_at"]);
    expect(html).toMatch(/data-filter="status\.op"[^>]*>.*?none of/s);
    expect(html).toMatch(/data-filter="created_at\.op"[^>]*>.*?in period/s);
    expect(html).toContain("Last 7 days");
    expect(html).toMatch(/data-option="last-7-days"[^>]*aria-selected="true"/);
  });

  test("a blank filter's pill reads the operator alone", () => {
    const html = render(<FilterPills activeOnly />, "f.note.blank=");
    expect(html).toContain("Note: blank");
  });

  test("the facet panel presses the values that remain", () => {
    const html = render(<FacetPanel field="status" />, "f.status.none_of=open");
    expect(html).toMatch(/data-facet="done"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-facet="open"[^>]*aria-pressed="false"/);
  });
});

describe("the narrowed-set controls, bound", () => {
  test("a client grid allows the text operators and Match any with no limit", () => {
    const html = render(
      <>
        {SIDEBAR}
        <FilterPills activeOnly />
      </>,
      "f.status.in=open&f.total.gte=100",
    );
    expect(html).toMatch(/data-field="note" data-type="text"/);
    expect(html).toContain('data-filter="note.op"');
    expect(html).toContain('data-field="combine"');
    expect(html).not.toMatch(/data-field="note"[^>]*data-unavailable/);
    expect(html).not.toMatch(/data-combine="or"[^>]*disabled/);
  });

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
  test("the Group button reads the URL's groups", () => {
    expect(render(<FilterBar />)).toContain(">Group<");
    expect(render(<FilterBar />, "group=region")).toContain("Group: Region");
    expect(render(<FilterBar />, "group=status,region")).toContain(
      "Group: Status › Region",
    );
  });

  test("the Group button shows only in the table layout", () => {
    expect(render(<FilterBar />, "layout=list")).not.toContain(
      'data-part="group-button"',
    );
    expect(render(<FilterBar />, "layout=board")).not.toContain(
      'data-part="group-button"',
    );
  });

  test("a grouped grid mounts with no rows of its own before the headers load", () => {
    const html = render(<DataGrid />, "group=status");
    expect(html).toContain('data-part="grid-scroller"');
    expect(html).toContain('data-feed-state="loading"');
    expect(html).not.toContain("data-row-id");
  });
});

describe("the controls in Edit mode", () => {
  test("every query control is unavailable with its reason, and no pill can be removed", () => {
    const reason = "Leave Edit mode to change this.";
    const html = render(
      <>
        <FilterBar />
        <FilterPills />
        <LayoutSwitch
          layouts={[
            { layout: "table", label: "Table" },
            { layout: "list", label: "List" },
          ]}
        />
      </>,
      "f.status.in=open&edit=1",
    );
    expect(html).toContain(reason);
    expect(html).toMatch(/<button[^>]*data-pill-remove[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*data-part="sort-button"[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*data-layout="list"[^>]*disabled/);
    expect(render(<FilterBar />)).not.toContain(reason);
  });

  test("?edit on a grid with no editable fields opens no Edit mode and locks nothing", () => {
    const html = renderToStaticMarkup(
      <StaticFilterGridProvider
        def={DEF}
        rows={TEST_ROWS}
        queryString="f.status.in=open&edit=1"
        columnPersistence={NO_PERSISTENCE}
      >
        <FilterPills />
        <EditableDataGrid />
      </StaticFilterGridProvider>,
    );
    expect(html).not.toContain("Leave Edit mode to change this.");
    expect(html).not.toMatch(/<button[^>]*data-pill-remove[^>]*disabled/);
    expect(html).not.toContain("data-edit-start");
    expect(html).toContain('data-part="grid-scroller"');
  });
});
