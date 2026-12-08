import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { createMemorySource } from "@kikstart/filter-grid/memory";

import { NO_PERSISTENCE } from "@kikstart/filter-grid";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { FilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { PagedList } from "./paged-list.tsx";

const server = createMemorySource(TEST_GRID_DEF, TEST_ROWS);

function renderPage(
  queryString: string,
  nextCursor: string | null,
  maxColumns?: number,
) {
  return renderToStaticMarkup(
    <FilterGridProvider
      def={TEST_GRID_DEF}
      server={server}
      queryString={queryString}
      initialPage={{ rows: TEST_ROWS.slice(0, 2), nextCursor }}
      pageSize={2}
      urlPrefix="shop"
      columnPersistence={NO_PERSISTENCE}
    >
      <PagedList
        titleField="name"
        badgeField="status"
        maxColumns={maxColumns}
      />
    </FilterGridProvider>,
  );
}

describe("the paged list on the server", () => {
  test("it renders the given page in the document and a next link that keeps the query", () => {
    const html = renderPage("shop.f.status.in=open&utm=mail", "abc");
    const items = html.match(/<li>/g) ?? [];
    expect(items).toHaveLength(2);
    expect(html).toContain(String(TEST_ROWS[0].name));
    const link = html.match(/<a[^>]*rel="next"[^>]*>/)?.[0] ?? "";
    expect(link).toContain('href="?shop.f.status.in=open&amp;shop.cursor=abc"');
    expect(html).toContain("Load more");
    expect(html).toContain("2 rows loaded in 1 keyset page");
  });

  test("the last page has no next link", () => {
    expect(renderPage("", null)).not.toContain('rel="next"');
  });

  test("maxColumns caps the cards in a row, and without it the cards fill the row", () => {
    expect(renderPage("", null, 3)).toContain(
      "calc((100% - 2 * var(--ui-spacing) * 2) / 3)",
    );
    expect(renderPage("", null)).not.toContain("grid-template-columns");
  });
});
