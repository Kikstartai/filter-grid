import { describe, expect, test } from "bun:test";

import { DataGrid } from "./data-grid.tsx";
import type { GridLinkProps } from "./grid-link.tsx";
import { renderGrid, renderLoaded } from "./grid.fixture.tsx";
import { RowOpen } from "./row-features.tsx";

function RouterLink(props: GridLinkProps) {
  return <a data-router-link="" {...props} />;
}

const toHref = (row: Record<string, unknown>) => `/things/${String(row.id)}`;

describe("the provider's link draws every row link", () => {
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
