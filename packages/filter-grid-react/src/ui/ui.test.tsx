import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NO_PERSISTENCE } from "@kikstart/filter-grid";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { EditableDataGrid } from "../edit/editable-data-grid.tsx";
import { StaticFilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { ColumnsMenu } from "./columns-menu.tsx";
import { DataGrid } from "./data-grid.tsx";
import { FilterBar, FilterChips, SortControl } from "./filter-bar.tsx";
import { FilterSidebar } from "./filter-sidebar.tsx";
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

describe("the bound filter containers", () => {
  test("FilterBar fills itself with every control by default", () => {
    const html = render(<FilterBar />);
    expect(html).toContain('data-field="search"');
    expect(html).toContain('data-field="status"');
    expect(html).toContain('data-field="sort"');
  });

  test("FilterBar renders the children it is given and nothing else", () => {
    const html = render(
      <FilterBar>
        <SortControl />
      </FilterBar>,
    );
    expect(html).toContain('data-field="sort"');
    expect(html).not.toContain('data-field="search"');
    expect(html).not.toContain('data-field="status"');
  });

  test("fields picks the filters a container shows, in that order", () => {
    const html = render(<FilterBar />, "", ["region", "status"]);
    const shown = [...html.matchAll(/data-field="([a-z_]+)"/g)].map(
      (match) => match[1],
    );
    expect(shown).toEqual([
      "search",
      "region",
      "status",
      "combine",
      "sort",
      "group",
    ]);
    const withText = render(<FilterBar />, "", ["region", "note"]);
    expect(withText).toMatch(/data-field="note" data-type="text"/);
    expect(withText).toContain("Note");
  });

  test("a field the def's filters leave out is no filter, even from the URL", () => {
    const html = render(<FilterBar />, "f.status.in=open", ["region"]);
    const shown = [...html.matchAll(/data-field="([a-z_]+)"/g)].map(
      (match) => match[1],
    );
    expect(shown.slice(0, 2)).toEqual(["search", "region"]);
    expect(shown).not.toContain("status");
  });

  test("a def listing every field shows a filter for every field", () => {
    const html = render(<FilterBar />);
    for (const field of DEF.fields) {
      expect(html).toContain(`data-field="${field.key}"`);
    }
  });

  test("FilterSidebar takes children the same way", () => {
    expect(
      render(
        <FilterSidebar>
          <SortControl />
        </FilterSidebar>,
      ),
    ).toContain("data-part");
  });
});

describe("an exclusion and a preset, bound", () => {
  const QUERY = "f.status.none_of=open&f.created_at.in_period=last-7-days";

  test("the chips word the intent the URL holds", () => {
    const html = render(<FilterChips />, QUERY);
    expect(html).toContain("Status none of:");
    expect(html).toContain('data-chip-value="open"');
    expect(html).toContain("Created in period Last 7 days");
  });

  test("the operator select shows none of, and the period its preset", () => {
    const html = render(<FilterBar />, QUERY, ["status", "created_at"]);
    expect(html).toMatch(/data-filter="status\.op"[^>]*>.*?none of/s);
    expect(html).toMatch(/data-filter="created_at\.op"[^>]*>.*?in period/s);
    expect(html).toContain("Last 7 days");
    expect(html).not.toContain('data-filter="created_at.min"');
  });

  test("a blank filter is a chip with no value", () => {
    const html = render(<FilterChips />, "f.note.blank=");
    expect(html).toContain("Note blank");
    expect(html).not.toContain("data-chip-value");
  });

  test("the facet panel presses the values that remain", () => {
    const html = render(<FacetPanel field="status" />, "f.status.none_of=open");
    expect(html).toMatch(/data-facet="done"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-facet="open"[^>]*aria-pressed="false"/);
  });
});

describe("the narrowed-set controls, bound", () => {
  test("a client grid allows the text operators and Match any with no limit", () => {
    const html = render(<FilterBar />);
    expect(html).toMatch(/data-field="note" data-type="text"/);
    expect(html).toContain('data-filter="note.op"');
    expect(html).toContain('data-field="combine"');
    expect(html).not.toMatch(/data-field="note"[^>]*data-unavailable/);
    expect(html).not.toMatch(/data-combine="or"[^>]*disabled/);
  });

  test("the URL sets them and the chips word them", () => {
    const html = render(
      <>
        <FilterBar />
        <FilterChips />
      </>,
      "f.status.in=open&f.total.gte=100&f.note.contains=gift&match=any",
    );
    expect(html).toMatch(/data-combine="or"[^>]*aria-checked="true"/);
    expect(html).toContain('value="gift"');
    expect(html).toContain("Note contains “gift”");
    expect(html).toContain("Total greater or equal");
    expect(html).toContain('data-chip="combine"');
    expect(html).toContain("Match any");
  });
});

describe("grouping, bound", () => {
  test("the group control lists the equality fields and the URL picks one", () => {
    const html = render(<FilterBar />, "group=region");
    expect(html).toContain('data-field="group"');
    expect(html).toMatch(/data-filter="group"[^>]*>.*Region/s);
    const chips = render(<FilterChips />, "group=region");
    expect(chips).toContain('data-chip="group"');
    expect(chips).toContain("Group: Region");
  });

  test("a first group makes a second level available, and the URL picks both", () => {
    expect(render(<FilterBar />)).not.toContain('data-field="subgroup"');
    const available = render(<FilterBar />, "group=status");
    expect(available).toContain('data-field="subgroup"');
    expect(available).toContain('aria-label="Then group by"');
    const nested = render(<FilterBar />, "group=status,region");
    expect(nested).toMatch(/data-filter="subgroup"[^>]*>.*Region/s);
    const chips = render(<FilterChips />, "group=status,region");
    expect(chips).toContain('data-chip="group"');
    expect(chips).toContain('data-chip="subgroup"');
    expect(chips).toContain("Then group: Region");
  });

  test("a grouped grid mounts with no rows of its own before the headers load", () => {
    const html = render(<DataGrid />, "group=status");
    expect(html).toContain('data-part="grid-scroller"');
    expect(html).toContain('data-feed-state="loading"');
    expect(html).not.toContain("data-row-id");
  });
});

describe("the controls in Edit mode", () => {
  test("every query control is unavailable with its reason, and no chip can be removed", () => {
    const reason = "Leave Edit mode to change this.";
    const html = render(
      <>
        <FilterBar />
        <FilterChips />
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
    expect(html).toMatch(/<button[^>]*data-chip-remove[^>]*disabled/);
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
        <FilterChips />
        <EditableDataGrid />
      </StaticFilterGridProvider>,
    );
    expect(html).not.toContain("Leave Edit mode to change this.");
    expect(html).not.toMatch(/<button[^>]*data-chip-remove[^>]*disabled/);
    expect(html).not.toContain("data-edit-start");
    expect(html).toContain('data-part="grid-scroller"');
  });
});
