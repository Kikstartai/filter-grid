import type { Page } from "@playwright/test";

import {
  countValue,
  dragBy,
  dragTo,
  expect,
  expectWidth,
  headers,
  openGrid,
  scroller,
  test,
} from "./fixtures";

async function fromRight(
  page: Page,
  selector: string,
): Promise<[number, number]> {
  return page.evaluate((s) => {
    const g = document
      .querySelector("[data-part=grid-scroller]")!
      .getBoundingClientRect();
    const b = document.querySelector(s)!.getBoundingClientRect();
    return [Math.round(g.right - b.right), Math.round(g.right - b.left)] as [
      number,
      number,
    ];
  }, selector);
}

async function expectPinnedLayout(page: Page) {
  expect(await fromRight(page, ".qg-header-cell.qg-select-cell")).toEqual([
    1, 41,
  ]);
  expect(await fromRight(page, "[data-header=order_number]")).toEqual([
    41, 151,
  ]);
}

test("right to left mirrors the grid", async ({ page }) => {
  await openGrid(page, "/rtl");
  expect(await page.locator(".workspace").getAttribute("dir")).toBe("rtl");
  expect(
    await page
      .locator("[data-part=grid]")
      .evaluate((element) => getComputedStyle(element).direction),
  ).toBe("rtl");
  await expectPinnedLayout(page);
  const handle = await fromRight(page, "[data-resize=customer_name]");
  const header = await fromRight(page, "[data-header=customer_name]");
  expect(Math.abs(handle[1] - header[1])).toBeLessThanOrEqual(8);

  await expectWidth(page, "customer_name", 200);
  await dragBy(page, page.locator('[data-resize="customer_name"]'), -100);
  await expectWidth(page, "customer_name", 300);
  await page.locator('[data-resize="customer_name"]').focus();
  await page.keyboard.press("ArrowLeft");
  await expectWidth(page, "customer_name", 310);
  await page.keyboard.press("Shift+ArrowRight");
  await expectWidth(page, "customer_name", 260);
  await page.keyboard.press("Escape");
  await expectWidth(page, "customer_name", 300);

  expect(await headers(page, 6)).toBe(
    "order_number,created_at,status_code,customer_name,total,region",
  );
  await page.locator('[data-header="status_code"]').focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await expect
    .poll(() => headers(page, 6))
    .toBe("order_number,created_at,customer_name,status_code,total,region");
  await dragTo(
    page,
    page.locator('[data-header="region"] .qg-header-label'),
    page.locator('[data-header="created_at"] .qg-header-label'),
  );
  await expect
    .poll(() => headers(page, 6))
    .toBe("order_number,region,created_at,customer_name,status_code,total");

  await scroller(page).evaluate((element) => element.scrollTo(-520, 400));
  await expect
    .poll(() => scroller(page).evaluate((element) => element.scrollLeft))
    .toBe(-520);
  await expectPinnedLayout(page);

  await page.locator("[data-part=columns-menu-trigger]").click();
  await page.locator('[data-column-pin="customer_name"]').click();
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => (await fromRight(page, "[data-header=customer_name]"))[0])
    .toBe(151);
});

test("right to left puts the sidebar at the start edge and mirrors the pills", async ({
  page,
}) => {
  await openGrid(page, "/rtl");
  const sidebar = page.locator("[data-part=filter-sidebar]");
  await expect(sidebar).toBeVisible();
  const sides = await page.evaluate(() => {
    const aside = document
      .querySelector("[data-part=filter-sidebar]")!
      .getBoundingClientRect();
    const content = document
      .querySelector(".qg-sidebar-content")!
      .getBoundingClientRect();
    return { asideRightOfContent: aside.left >= content.right - 1 };
  });
  expect(sides).toEqual({ asideRightOfContent: true });

  await sidebar.locator("[data-part=sidebar-add]").click();
  await page.locator('[data-add-filter="status_code"]').click();
  const list = sidebar.locator("[data-filter=status_code]");

  await list.locator("[data-option=paid]").click();
  await list.locator("[data-option=shipped]").click();
  await expect(page).toHaveURL(/f\.status_code\.in=shipped/);
  const pill = page.locator('[data-pill="status_code"]');
  await expect(pill).toHaveText("Status: Paid, Shipped");
  const placement = await page.evaluate(() => {
    const text = document
      .querySelector('[data-pill="status_code"]')!
      .getBoundingClientRect();
    const remove = document
      .querySelector('[data-pill-remove="status_code"]')!
      .getBoundingClientRect();
    const clear = document
      .querySelector("[data-pills-clear]")!
      .getBoundingClientRect();
    return {
      removeLeftOfText: remove.right <= text.left + 1,
      clearLeftOfPill: clear.right <= text.left,
    };
  });
  expect(placement).toEqual({ removeLeftOfText: true, clearLeftOfPill: true });
  await expect(countValue(page)).toHaveAttribute("data-count", /\d+/);
});

test("beside the sidebar the grid scrolls in its own box and draws only the rows on screen", async ({
  page,
}) => {
  await openGrid(page, "/rtl");
  const scroller = page.locator("[data-part=grid-scroller]");
  const box = await scroller.boundingBox();
  expect(box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(await page.locator("[data-row]").count()).toBeLessThan(100);
});
