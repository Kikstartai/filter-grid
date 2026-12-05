import { expect, test } from "./fixtures";

const items = "[data-part=paged-items] > li";
const titles = `${items} .qg-card-title`;
const loadMore = "[data-load-more]";

test.describe("without script", () => {
  test.use({ javaScriptEnabled: false });

  test("the first page is in the HTML, and the next link opens the page after it", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(page.locator(items)).toHaveCount(24);
    const last = await page.locator(titles).last().textContent();
    const next = page.locator(`a${loadMore}[rel=next]`);
    await expect(next).toHaveText("Load more");
    await next.click();
    await expect(page).toHaveURL(/\/storefront\?cursor=/);
    await expect(page.locator(items)).toHaveCount(24);
    const first = await page.locator(titles).first().textContent();
    expect(
      [last, first].sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual([last, first]);
    expect(first).not.toBe(last);
  });
});

test("with script, Load more appends the next page in place", async ({
  page,
}) => {
  await page.goto("/storefront");
  await expect(page.locator(items)).toHaveCount(24);
  await page.locator(loadMore).click();
  await expect(page.locator(items)).toHaveCount(48);
  await expect(page).toHaveURL(/\/storefront$/);
  await expect(page.locator("[data-status=loaded]")).toHaveText(
    "48 rows loaded in 2 keyset pages",
  );
});

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

async function listBoxes(
  page: import("@playwright/test").Page,
  selector: string,
): Promise<Box[]> {
  return page
    .locator(selector)
    .evaluateAll((elements) =>
      elements.map(
        (element) => element.getBoundingClientRect().toJSON() as Box,
      ),
    );
}

for (const size of [
  { width: 375, height: 812 },
  { width: 800, height: 900 },
  { width: 1280, height: 900 },
]) {
  test.describe(`at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test("the facets sit whole above the products, and nothing covers a card", async ({
      page,
    }) => {
      await page.goto("/storefront");
      await expect(page.locator(items)).toHaveCount(24);
      const [facets] = await listBoxes(page, ".qg-facets");
      const [list] = await listBoxes(page, "[data-part=paged-items]");
      expect(facets.y + facets.height).toBeLessThanOrEqual(list.y);
      const [strip] = await listBoxes(page, ".qg-facet-list");
      expect(strip.x).toBeGreaterThanOrEqual(facets.x);
      expect(strip.x + strip.width).toBeLessThanOrEqual(
        facets.x + facets.width + 0.5,
      );
      const last = page.locator(".qg-facets .qg-facet").last();
      await last.scrollIntoViewIfNeeded();
      const [shown] = await listBoxes(page, ".qg-facets .qg-facet:last-child");
      expect(shown.x).toBeGreaterThanOrEqual(strip.x - 0.5);
      expect(shown.x + shown.width).toBeLessThanOrEqual(
        strip.x + strip.width + 0.5,
      );
      expect(shown.y + shown.height).toBeLessThanOrEqual(
        facets.y + facets.height + 0.5,
      );
      const cards = await listBoxes(page, items);
      for (const brand of await listBoxes(
        page,
        ".workspace-foot [data-brand=by-kikstart]",
      )) {
        expect(cards.filter((card) => overlaps(card, brand))).toEqual([]);
      }
    });
  });
}
