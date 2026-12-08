import type { Page } from "@playwright/test";

import { expect, openGrid, pressTimes, test } from "../e2e/fixtures";

const MOVES = 10;
const DOWN_MOVES = 8;
const PAIR_GAP_MS = 100;
const THROTTLED_MOVES = 20;
const REPLACE_THROTTLE_MS = 250;
const TIMER_SLACK_MS = 20;

interface GridWrites {
  times: number[];
}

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

// Next has patched history by now, so the wrapper sits outside Next's version and sees the grid's own calls before Next marks their state.
async function recordGridWrites(page: Page) {
  await page.evaluate(() => {
    const writes: GridWrites = { times: [] };
    Object.assign(window, { gridWrites: writes });
    for (const method of ["pushState", "replaceState"] as const) {
      const next = history[method];
      history[method] = function (data, unused, url) {
        if (!(data as { __NA?: boolean } | null)?.__NA) {
          writes.times.push(performance.now());
        }
        next.call(history, data, unused, url);
      };
    }
  });
}

async function listWriteGaps(page: Page): Promise<number[]> {
  const times = await page.evaluate(
    () => (window as unknown as { gridWrites: GridWrites }).gridWrites.times,
  );
  return times.slice(1).map((time, index) => time - times[index]);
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
    await pressTimes(page, "ArrowDown", DOWN_MOVES);
    await expect(panel(page)).toHaveAttribute("aria-label", ninth);
    await expect(page).toHaveURL(/[?&]row=[0-9a-f-]{36}/);

    await page.goBack();
    await expect(page).not.toHaveURL(/[?&]row=/);
    await expect(panel(page)).toHaveCount(0);
  });

  test("Next row clicked fast writes history at most once per throttle interval", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-row-open]").first().click();
    await expect(panel(page)).toHaveAttribute(
      "aria-label",
      await orderNumber(page, 0),
    );
    await recordGridWrites(page);
    await clickFast(page, "next", THROTTLED_MOVES);
    await expect(page.locator("[data-open-row]")).toHaveAttribute(
      "data-row",
      String(THROTTLED_MOVES),
    );
    await page.waitForTimeout(REPLACE_THROTTLE_MS * 2);
    const gaps = await listWriteGaps(page);
    expect(gaps.length).toBeGreaterThan(0);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(
      REPLACE_THROTTLE_MS - TIMER_SLACK_MS,
    );
  });
});
