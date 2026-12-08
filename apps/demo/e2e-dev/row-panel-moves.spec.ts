import type { Page } from "@playwright/test";

import { expect, openGrid, test } from "../e2e/fixtures";

const MOVES = 10;
const DOWN_MOVES = 8;
const PAIR_GAP_MS = 100;

const panel = (page: Page) => page.locator("[data-part=row-panel]");
const orderCell = (page: Page, row: number) =>
  page.locator(`[data-row="${row}"] [data-field="order_number"]`);

async function orderNumber(page: Page, row: number): Promise<string> {
  return ((await orderCell(page, row).textContent()) ?? "").trim();
}

// Each second click lands before the router's render from the first commits, which no pace of Playwright clicks guarantees.
async function clickFast(page: Page, name: string, times: number) {
  for (let pair = 0; pair < times / 2; pair += 1) {
    await page.evaluate(async (selector) => {
      document.querySelector<HTMLElement>(selector)?.click();
      await Promise.resolve();
      await Promise.resolve();
      document.querySelector<HTMLElement>(selector)?.click();
    }, `[data-row-panel="${name}"]`);
    await page.waitForTimeout(PAIR_GAP_MS);
  }
}

test.describe("next dev, moving through rows from the row panel on /orders", () => {
  test("Next row and Previous row clicked fast log no error and land on the right row", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const first = await orderNumber(page, 0);
    const eleventh = await orderNumber(page, MOVES);
    await page.locator("[data-row-open]").first().click();
    await expect(panel(page)).toHaveAttribute("aria-label", first);

    await clickFast(page, "next", MOVES);
    await expect(panel(page)).toHaveAttribute("aria-label", eleventh);
    await expect(page.locator("[data-open-row]")).toHaveAttribute(
      "data-row",
      String(MOVES),
    );

    await clickFast(page, "previous", MOVES);
    await expect(panel(page)).toHaveAttribute("aria-label", first);
  });

  test("Down pressed fast logs no error, the panel follows and Back restores the previous entry", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const ninth = await orderNumber(page, DOWN_MOVES);
    await page.locator("[data-row-open]").first().click();
    await page.locator('[data-row="0"] [data-field="customer_name"]').click();
    for (let move = 0; move < DOWN_MOVES; move += 1) {
      await page.keyboard.press("ArrowDown");
    }
    await expect(panel(page)).toHaveAttribute("aria-label", ninth);
    await expect(page).toHaveURL(/[?&]row=[0-9a-f-]{36}/);

    await page.goBack();
    await expect(page).not.toHaveURL(/[?&]row=/);
    await expect(panel(page)).toHaveCount(0);
  });
});
