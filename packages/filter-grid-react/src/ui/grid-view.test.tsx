import { describe, expect, test } from "bun:test";

import type { GridRow } from "@kikstart/filter-grid";

import { GridView, type GridViewProps } from "./grid-view.tsx";
import { TEST_GRID_DEF } from "./fields.fixture.ts";
import {
  createMemoryDataSource,
  renderGrid,
  renderLoaded,
} from "./grid.fixture.tsx";
import { RowList, type RowListProps } from "./row-list.tsx";

function renderAt(viewType: string, views: GridViewProps = {}) {
  return renderLoaded(<GridView {...views} />, {
    queryString: `view-type=${viewType}`,
  });
}

describe("GridView", () => {
  test("an offered view type given no component gets the library's own", async () => {
    expect(await renderAt("table")).toContain('data-part="grid"');
    expect(await renderAt("list")).toContain('data-part="list"');
    expect(await renderAt("cards")).toContain('data-part="cards"');
    expect(await renderAt("board")).toContain('data-board-state="loading"');
  });

  test("a given component draws its own view type only", async () => {
    const views = { cards: () => <p>My cards</p> };
    expect(await renderAt("cards", views)).toBe("<p>My cards</p>");
    expect(await renderAt("list", views)).not.toContain("My cards");
  });
});

describe("the list", () => {
  function renderList(props: RowListProps = {}) {
    return renderLoaded(<RowList {...props} />, {
      queryString: "sort=created_at.asc",
    });
  }

  test("a row is its title and end values, whose labels are only read", async () => {
    const html = await renderList({
      titleField: "name",
      endFields: ["region", "note"],
    });
    expect(html).toContain(
      '<div class="fg-list-title"><bdi>Name 0</bdi></div><dl class="fg-list-end"><div class="fg-list-value" style="--fg-list-value:150px"><dt><bdi>Region:</bdi></dt><dd><bdi>North</bdi></dd></div>',
    );
    expect(html).toContain('<div class="fg-list-value" data-blank=""');
    expect(html).not.toContain("fg-list-icon");
  });

  test("with no end fields given, the next two visible fields end the row", async () => {
    const html = await renderList({ titleField: "name" });
    const labels = [...html.matchAll(/<dt><bdi>(\w+):/g)].map(
      ([, label]) => label,
    );
    expect(labels.slice(0, 4)).toEqual(["ID", "Number", "ID", "Number"]);
  });

  test("an icon is given the row and hidden from screen readers", async () => {
    const html = await renderList({
      icon: ({ row }: { row: GridRow }) => <i>{String(row.region)}</i>,
    });
    expect(html).toContain(
      '<span class="fg-list-icon" aria-hidden="true"><i>north</i></span>',
    );
  });

  test("a row with a blank title is named by its key, and opens by it", async () => {
    const rows = [{ id: "row-0", number: 1, name: null, region: "north" }];
    const html = await renderLoaded(
      <RowList titleField="name" onRowOpen={() => undefined} />,
      { rows },
    );
    expect(html).toMatch(/data-row-open="row-0"[^>]*><bdi>row-0<\/bdi>/);
    expect(html).toContain('aria-label="row-0"');
  });

  test("it says when it is loading, empty or has failed", async () => {
    const states = [
      renderGrid(<RowList />),
      await renderLoaded(<RowList />, { rows: [] }),
      await renderLoaded(<RowList />, {
        source: {
          ...createMemoryDataSource(TEST_GRID_DEF, []),
          listRows: () => Promise.reject(new Error("down")),
        },
      }),
    ];
    expect(states[0]).toContain('data-feed-state="loading"');
    expect(states[1]).toContain("No rows match.");
    expect(states[2]).toContain('data-feed-state="error"');
  });

  test("links and actions stay out of the tab order, as on a card", async () => {
    const html = await renderList({
      titleField: "name",
      rowHref: (row) => `/things/${row.id}`,
      rowActions: () => <span>Rename</span>,
    });
    expect(html).toMatch(/<a class="fg-row-open"[^>]*tabindex="-1"/);
    expect(html).toMatch(/data-row-actions="row-0"[^>]*tabindex="-1"/);
    expect(html).toContain('aria-label="Name 0"');
  });
});
