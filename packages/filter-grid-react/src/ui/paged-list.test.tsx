import { readGridQuery, NO_STORAGE } from "@kikstart/filter-grid";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { createMemorySource } from "@kikstart/filter-grid/memory";

import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { FilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { PagedList, type PagedListProps } from "./paged-list.tsx";

const server = createMemorySource(TEST_GRID_DEF, TEST_ROWS);

function renderPage(
  queryString: string,
  nextCursor: string | null,
  maxColumns?: number,
  props: Partial<PagedListProps> = {},
) {
  return renderToStaticMarkup(
    <FilterGridProvider
      storage={NO_STORAGE}
      def={TEST_GRID_DEF}
      server={server}
      initialState={{
        query: readGridQuery(TEST_GRID_DEF, queryString, "shop"),
      }}
      initialPage={{ rows: TEST_ROWS.slice(0, 2), nextCursor }}
      pageSize={2}
      urlPrefix="shop"
    >
      <PagedList
        titleField="name"
        badgeField="status"
        maxColumns={maxColumns}
        {...props}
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
    expect(html).toContain(
      'data-status="loaded" data-value="2" data-pages="1"',
    );
  });

  test("maxColumns caps the cards in a row, and without it the cards fill the row", () => {
    expect(renderPage("", null, 3)).toContain(
      "calc((100% - 2 * var(--ui-spacing) * 2) / 3)",
    );
    expect(renderPage("", null)).not.toContain("grid-template-columns");
  });
});

describe("an application's card in the paged list", () => {
  test("without a card the default card is drawn", () => {
    const html = renderPage("", null);
    expect(html).not.toContain("fg-card-custom");
    expect(html).toContain('<h3 class="fg-card-title">');
    expect(html).toContain('<span class="fg-badge" data-value="open">');
  });
});
