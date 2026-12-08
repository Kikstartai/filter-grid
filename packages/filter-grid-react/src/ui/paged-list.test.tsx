import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { createMemorySource } from "@kikstart/filter-grid/memory";

import { NO_PERSISTENCE } from "@kikstart/filter-grid";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { FilterGridProvider } from "../provider/filter-grid-provider.tsx";
import type { GridCardProps } from "./card-list.tsx";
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

function ProductCard({ row, title }: GridCardProps) {
  return (
    <section data-product={String(row.id)}>
      <h3>{title}</h3>
      <p>{String(row.region)}</p>
    </section>
  );
}

describe("an application's card in the paged list", () => {
  test("the server's first page draws the card in the list item's article, with the title value as its heading", () => {
    const html = renderPage("", "abc", undefined, { card: ProductCard });
    expect(html.match(/data-product=/g)).toHaveLength(2);
    expect(html).toContain(
      '<li><article class="qg-card qg-card-custom"><section data-product="row-0"><h3><bdi>Name 0</bdi></h3>',
    );
    expect(html).not.toContain("qg-badge");
    expect(html).not.toContain("qg-card-details");
    expect(html).toContain('rel="next"');
  });

  test("without a card the default card is drawn", () => {
    const html = renderPage("", null);
    expect(html).not.toContain("qg-card-custom");
    expect(html).toContain('<h3 class="qg-card-title">');
    expect(html).toContain('<span class="qg-badge" data-value="open">');
  });
});
