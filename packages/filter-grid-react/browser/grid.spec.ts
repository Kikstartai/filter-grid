import type { Page } from "@playwright/test";

import {
  addFilterOption,
  cells,
  column,
  expect,
  expectCount,
  filterPanel,
  openGrid,
  pills,
  test,
  texts,
} from "./fixtures.ts";

const headerSort = (page: Page, field: string) =>
  page.locator(`[data-header-sort="${field}"]`);
const sortButton = (page: Page) => page.locator("[data-part=sort-button]");
const groupButton = (page: Page) => page.locator("[data-part=group-button]");
const toggle = (page: Page, value: string) =>
  page.locator(`[data-group-toggle='${value}']`);
const groupCount = (page: Page, value: string) =>
  page.locator(`[data-group-count='${value}']`);

async function countOf(page: Page, value: string): Promise<number> {
  const text = await groupCount(page, value).textContent();
  return Number(text?.replace(/\D/g, ""));
}

test("a filter added from Add filter narrows the rows and the count, and removing its pill brings them back", async ({
  page,
}) => {
  await openGrid(page, "/table");
  await expectCount(page, 40);
  await addFilterOption(page, "status", "done");
  await expectCount(page, 13);
  expect(new Set(await texts(cells(page, "status")))).toEqual(
    new Set(["Done"]),
  );
  await page.locator("[data-filter=search]").fill("Apple");
  await page.locator("[data-filter=search]").press("Enter");
  await expectCount(page, 2);
  expect(await column(page, "title", 2)).toEqual(["Apple 9", "Apple 33"]);
  await pills(page).locator('[data-pill-remove="status"]').click();
  await expect(page).not.toHaveURL(/f\.status/);
  await expectCount(page, 5);
});

test("Escape in a text filter closes its popover and keeps the filter, and its clear button removes it", async ({
  page,
}) => {
  await openGrid(page, "/table");
  await pills(page).locator("[data-part=add-filter-trigger]").click();
  await page.locator('[data-add-filter="title"]').click();
  const input = filterPanel(page).locator('[data-filter="title.value"]');
  await input.fill("Apple");
  await expect(page).toHaveURL(/f\.title\.contains=Apple/i);
  await input.press("Escape");
  await expect(filterPanel(page)).toHaveCount(0);
  await expect(page).toHaveURL(/f\.title\.contains=Apple/i);
  await pills(page).locator('[data-pill="title"]').click();
  await filterPanel(page).locator('[data-filter-clear="title"]').click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(page).not.toHaveURL(/f\.title/);
});

test("a header sort orders the rows, and the Sort menu reverses it", async ({
  page,
}) => {
  await openGrid(page, "/table");
  expect(await column(page, "number", 3)).toEqual(["1", "2", "3"]);
  await headerSort(page, "points").click();
  await expect(page).toHaveURL(/sort=points\.asc/);
  await expect(headerSort(page, "points")).toHaveAttribute(
    "data-sorted",
    "asc",
  );
  await expect.poll(() => column(page, "points", 3)).toEqual(["1", "1", "1"]);
  await expect(sortButton(page)).toContainText("Points");
  await sortButton(page).click();
  await page.locator('[data-sort-entry="points:desc"]').click();
  await expect(page.locator("[data-part=sort-menu]")).toHaveCount(0);
  await expect(page).toHaveURL(/sort=points\.desc/);
  await expect
    .poll(() => column(page, "points", 3))
    .toEqual(["13", "13", "13"]);
});

test("grouping by status shows one header per status with its count, and a header opens its rows", async ({
  page,
}) => {
  await openGrid(page, "/table");
  await groupButton(page).click();
  await page.locator('[data-group-entry="status"]').click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/group=status/);
  await expect(page.locator("[data-group]")).toHaveCount(3);
  await expect(page.locator("[data-row-id]")).toHaveCount(0);
  expect(await countOf(page, "todo")).toBe(14);
  expect(await countOf(page, "doing")).toBe(13);
  expect(await countOf(page, "done")).toBe(13);
  await toggle(page, "doing").click();
  await expect(toggle(page, "doing")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("[data-row-id]")).toHaveCount(13);
  expect(new Set(await texts(cells(page, "status")))).toEqual(
    new Set(["Doing"]),
  );
});

test("the arrow keys move the focused cell", async ({ page }) => {
  await openGrid(page, "/table");
  const active = page.locator("[data-status=active]");
  await page.locator('[data-row="2"] [data-col="1"]').click();
  await expect(active).toHaveAttribute("data-value", "2:1");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(active).toHaveAttribute("data-value", "3:2");
  await expect(page.locator('[data-row="3"] [data-col="2"]')).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await expect(active).toHaveAttribute("data-value", "1:1");
  await expect(page.locator('[data-row="1"] [data-col="1"]')).toBeFocused();
});

test("the view type switch moves the same rows into the card list", async ({
  page,
}) => {
  await openGrid(page, "/table");
  await page
    .locator('[data-part=view-type-switch] [data-view-type="list"]')
    .click();
  await expect(page).toHaveURL(/view-type=list/);
  await expect(page.locator("[data-part=list]")).toBeVisible();
  await expect(page.locator("[data-card]").first()).toContainText("Apple 1");
  await expectCount(page, 40);
});
