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
