import { describe, expect, test } from "bun:test";

import { CardList } from "./card-list.tsx";
import { DataGrid } from "./data-grid.tsx";
import type { GridLinkProps } from "./grid-link.tsx";
import { renderGrid, renderLoaded } from "./grid.fixture.tsx";
import { RowOpen } from "./row-features.tsx";

function RouterLink(props: GridLinkProps) {
  return <a data-router-link="" {...props} />;
}

const toHref = (row: Record<string, unknown>) => `/things/${String(row.id)}`;

const LAYOUTS = [
  ["the table", "", <DataGrid key="table" rowHref={toHref} />],
  [
    "the card list",
    "sort=created_at.asc",
    <CardList
      key="list"
      titleField="number"
      badgeField="status"
      rowHref={toHref}
    />,
  ],
] as const;

describe("the provider's link draws every row link", () => {
  for (const [name, queryString, element] of LAYOUTS) {
    test(`in ${name}`, async () => {
      const html = await renderLoaded(element, {
        link: RouterLink,
        queryString,
      });
      expect(html).toMatch(
        /<a data-router-link="" class="qg-row-open" href="\/things\/row-\d+" tabindex="-1" data-row-open="row-\d+">/,
      );
      expect(html.match(/data-row-open=/g)?.length).toBe(
        html.match(/data-router-link=/g)?.length,
      );
    });
  }

  test("in the board's cards, which draw their link through the same RowOpen", () => {
    const html = renderGrid(
      <RowOpen row={{ id: "row-3" }} id="row-3" rowHref={toHref}>
        Open
      </RowOpen>,
      { link: RouterLink },
    );
    expect(html).toBe(
      '<a data-router-link="" class="qg-row-open" href="/things/row-3" tabindex="-1" data-row-open="row-3">Open</a>',
    );
  });

  test("an unsafe href is still refused", async () => {
    const html = await renderLoaded(
      <DataGrid rowHref={() => "javascript:alert(1)"} />,
      { link: RouterLink },
    );
    expect(html).not.toContain("data-router-link");
    expect(html).not.toContain("javascript:");
  });
});
