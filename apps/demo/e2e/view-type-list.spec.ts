import type { Page } from "@playwright/test";

import { expect, loaded, open, openGrid, test } from "./fixtures";

const option = (page: Page, name: string) => page.getByRole("radio", { name });
const checks = (page: Page) =>
  page.getByRole("checkbox", { name: "Select row" });
const ticked = (page: Page) =>
  page.locator('[data-select-row][aria-checked="true"]');
const listRows = (page: Page) => page.locator("[data-part=list] [data-card]");
const selectedCount = (page: Page) => page.locator("[data-selection=rows]");
const selectedMatching = (page: Page) =>
  page.locator("[data-selection=matching]");

function readTicked(page: Page): Promise<string[]> {
  return ticked(page).evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-select-row") ?? "").sort(),
  );
}

test("journey 1: a view type the def does not offer opens the table, with its Columns menu and no Board to pick", async ({
  page,
}) => {
  await open(page, "/components?view-type=board");
  await expect(page.locator("[data-part=grid]")).toBeVisible();
  await expect(option(page, "Table")).toBeChecked();
  await expect(page.getByRole("button", { name: "Columns" })).toBeVisible();
  await expect(option(page, "List")).toBeVisible();
  await expect(option(page, "Cards")).toBeVisible();
  await expect(option(page, "Board")).toHaveCount(0);
});

test("journey 2: the second icon is List, and it shows one line per order that loads more as it scrolls", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  const second = page
    .getByRole("radiogroup", { name: "View type" })
    .getByRole("radio")
    .nth(1);
  await second.hover();
  await expect(page.getByRole("tooltip")).toHaveText("List");
  await second.click();
  await expect(page).toHaveURL(/view-type=list/);
  const first = listRows(page).first();
  await expect(first).toBeVisible();
  expect((await first.boundingBox())?.height).toBeLessThanOrEqual(48);
  await expect(page.getByRole("columnheader")).toHaveCount(0);
  const labels = await first
    .getByRole("term")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
  expect(labels.length).toBeGreaterThan(0);
  expect(Math.max(...labels)).toBeLessThanOrEqual(1);
  const before = Number(await loaded(page).getAttribute("data-value"));
  await first.hover();
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, 8000);
        return Number(await loaded(page).getAttribute("data-value"));
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(before);
});

test("journey 3: two rows ticked in the table stay ticked in the cards, the list and the board, and Clear clears them", async ({
  page,
}) => {
  await open(page, "/memory");
  await checks(page).nth(0).click();
  await checks(page).nth(1).click();
  await expect(selectedCount(page)).toHaveText("2 selected");
  const ids = await readTicked(page);
  expect(ids).toHaveLength(2);
  for (const name of ["Cards", "List", "Board"]) {
    await option(page, name).click();
    await expect(option(page, name)).toBeChecked();
    await expect(selectedCount(page)).toHaveText("2 selected");
    if (name === "Cards") {
      await expect.poll(() => readTicked(page)).toEqual(ids);
    }
  }
  await page.getByRole("button", { name: "Clear selection" }).click();
  await option(page, "Table").click();
  await expect(checks(page).first()).toBeVisible();
  await expect(ticked(page)).toHaveCount(0);
});

test("journey 4: every matching order stays selected from the list to the cards, and a new sort clears it", async ({
  page,
}) => {
  await open(page, "/orders?view-type=list&f.region.in=gauteng");
  await expect(listRows(page).first()).toBeVisible();
  await page.getByRole("checkbox", { name: "Select all loaded rows" }).click();
  await page
    .getByRole("button", { name: /^Select all .+ that match$/ })
    .click();
  await expect(selectedMatching(page)).toBeVisible();
  await option(page, "Cards").click();
  await expect(
    page.locator("[data-part=cards] [data-card]").first(),
  ).toBeVisible();
  await expect(selectedMatching(page)).toBeVisible();
  await expect(
    page.locator('[data-select-row][aria-checked="false"]'),
  ).toHaveCount(0);
  await page.locator("[data-part=sort-button]").click();
  await page
    .getByRole("menu")
    .getByText("Total", { exact: false })
    .first()
    .click();
  await expect(page).toHaveURL(/sort=total/);
  await expect(selectedMatching(page)).toBeHidden();
  await expect(ticked(page)).toHaveCount(0);
});

test("journey 5: the list works by keyboard: arrows, Space, Enter, and Shift+F10 with Escape back to the row", async ({
  page,
}) => {
  await open(page, "/features?view-type=list");
  await expect(listRows(page).first()).toBeVisible();
  await page.getByRole("checkbox", { name: "Select all loaded rows" }).focus();
  await page.keyboard.press("Tab");
  await expect(listRows(page).first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const second = listRows(page).nth(1);
  await expect(second).toBeFocused();
  await page.keyboard.press("Space");
  await expect(selectedCount(page)).toHaveText("1 selected");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-grid-note]")).toHaveText(
    `Opened ${await second.getAttribute("aria-label")}`,
  );
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(second).toBeFocused();
});

for (const { path, dialog } of [
  { path: "/orders?view-type=list", dialog: "orders" },
  { path: "/editing?view-type=list", dialog: "editing" },
]) {
  test(`journey 5: Enter on a list row of the ${dialog} page opens its panel`, async ({
    page,
  }) => {
    await open(page, path);
    await listRows(page).first().focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/[?&]row=/);
    await expect(page.locator("[data-part=row-panel]")).toBeVisible();
    await expect(listRows(page).first()).toHaveAttribute("data-open-row", "");
  });
}
