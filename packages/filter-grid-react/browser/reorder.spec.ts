import type { Page } from "@playwright/test";

import { center, column, expect, openGrid, test } from "./fixtures.ts";

const handles = (page: Page) => page.locator("[data-reorder-handle]");

async function drag(page: Page, from: number, to: number) {
  const start = await center(handles(page).nth(from));
  const end = await center(handles(page).nth(to));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 8, { steps: 2 });
  await page.mouse.move(end.x, end.y + 6, { steps: 10 });
  await page.mouse.up();
}

test("in manual order a row dragged by its handle takes its new place, and the order is read back after another sort", async ({
  page,
}) => {
  await openGrid(page, "/table?sort=rank.asc");
  expect(await column(page, "number", 4)).toEqual(["40", "39", "38", "37"]);
  await drag(page, 0, 2);
  await expect
    .poll(() => column(page, "number", 4))
    .toEqual(["39", "38", "40", "37"]);

  await page.locator('[data-header-sort="number"]').click();
  await expect(page).not.toHaveURL(/sort=rank/);
  await expect.poll(() => column(page, "number", 2)).toEqual(["1", "2"]);
  const handle = handles(page).first();
  await expect(handle).toHaveAttribute("aria-label", "Switch to manual order");
  await handle.click();
  await expect(page).toHaveURL(/sort=rank\.asc/);
  await page.locator(".fg-grid-scroller").evaluate((el) => el.scrollTo(0, 0));
  await expect
    .poll(() => column(page, "number", 4))
    .toEqual(["39", "38", "40", "37"]);
});

test("a row picked up with the keyboard keeps its handle focused as it moves, and drops in its new place", async ({
  page,
}) => {
  await openGrid(page, "/table?sort=rank.asc");
  expect(await column(page, "number", 4)).toEqual(["40", "39", "38", "37"]);
  await handles(page).first().focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(handles(page).nth(2)).toHaveAttribute("data-moving", "");
  await expect(handles(page).nth(2)).toBeFocused();
  await page.keyboard.press("Space");
  await expect
    .poll(() => column(page, "number", 4))
    .toEqual(["39", "38", "40", "37"]);
  await expect(handles(page).nth(2)).toBeFocused();
});
