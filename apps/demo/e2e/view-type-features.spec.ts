import type { Locator, Page } from "@playwright/test";

import { expect, open, test } from "./fixtures";

function note(page: Page): Locator {
  return page.locator("[data-grid-note]");
}

function laneCards(page: Page, lane: string): Locator {
  return page.locator(`[data-column="${lane}"] [data-card]`);
}

async function laneLabels(page: Page, lane: string): Promise<string[]> {
  const cards = await laneCards(page, lane).evaluateAll((els) =>
    els
      .map((el) => ({
        index: Number((el as HTMLElement).dataset.index),
        id: (el as HTMLElement).dataset.card ?? "",
      }))
      .sort((a, b) => a.index - b.index)
      .map((card) => card.id),
  );
  return cards.slice(0, 3);
}

async function openCards(page: Page) {
  await open(page, "/memory?view-type=cards");
  await expect(
    page.locator("[data-part=cards] [data-card]").first(),
  ).toBeVisible();
}

async function openBoard(page: Page) {
  await open(page, "/memory?view-type=board");
  await expect(laneCards(page, "todo").first()).toBeVisible();
}

async function switchViewType(page: Page, viewType: string) {
  await page
    .getByRole("radiogroup", { name: "View type" })
    .getByRole("radio", { name: viewType })
    .click();
}

test.describe("row features in the cards", () => {
  test("checks select cards, Shift extends, and a bulk action reads the selection", async ({
    page,
  }) => {
    await openCards(page);
    const bar = page.locator("[data-part=cards-selection]");
    await expect(bar).toBeHidden();
    const checks = page.locator("[data-part=cards] [data-select-row]");
    await checks.nth(0).click();
    await checks.nth(3).click({ modifiers: ["Shift"] });
    await expect(bar.locator("[data-selection=rows]")).toHaveText("4 selected");
    await expect(checks.nth(2)).toHaveAttribute("aria-checked", "true");
    await bar.locator("[data-bulk-action]").click();
    await page.locator("[data-bulk-archive]").click();
    const demo = page.locator("[data-demo-action]");
    await expect(demo).toContainText("This is a demo action");
    await expect(demo).toContainText("4 rows by id");
    await demo.getByRole("button", { name: "OK" }).click();
    await expect(bar).toBeHidden();
  });

  test("a click on the title, Enter on a card and its actions menu open and act on that row", async ({
    page,
  }) => {
    await openCards(page);
    await page.locator("[data-part=cards] [data-row-open]").first().click();
    await expect(note(page)).toHaveText(/^Opened /);
    const card = page.locator('[data-part=cards] article[tabindex="0"]');
    await card.focus();
    await page.keyboard.press("ArrowRight");
    const second = page.locator("[data-part=cards] [data-card]").nth(1);
    await expect(second).toBeFocused();
    const label = await second.getAttribute("aria-label");
    await page.keyboard.press("Enter");
    await expect(note(page)).toHaveText(`Opened ${label}`);
    await page.keyboard.press("Space");
    await expect(
      page.locator("[data-part=cards-selection] [data-selection=rows]"),
    ).toHaveText("1 selected");
    await page.keyboard.press("Shift+F10");
    const menu = page.locator("[data-part=row-actions-menu]");
    await expect(menu).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(note(page)).toHaveText(`duplicate: ${label}`);
    await page.locator("[data-part=cards] [data-row-actions]").first().click();
    await menu.getByText("Open").click();
    await expect(note(page)).toHaveText(/^open: /);
  });
});

test.describe("an application's card in the cards", () => {
  test("the catalog's own card shows each row, its title links to the row's page, and selection and actions still work", async ({
    page,
  }) => {
    await open(page, "/components");
    await switchViewType(page, "Cards");
    await expect(page).toHaveURL(/view-type=cards/);
    const cards = page.locator("[data-part=cards] [data-card]");
    const first = cards.first();
    await expect(first.locator("[data-catalog-card]")).toBeVisible();
    await expect(first.locator("[data-catalog-price]")).toHaveText(/^\$/);
    await expect(first.locator(".fg-badge")).toHaveCount(0);
    const label = await first.getAttribute("aria-label");
    await first.locator("[data-select-row]").click();
    await expect(
      page.locator("[data-part=cards-selection] [data-selection=rows]"),
    ).toHaveText("1 selected");
    await first.locator("[data-row-actions]").click();
    await page
      .locator("[data-part=row-actions-menu]")
      .getByText("Duplicate")
      .click();
    await expect(note(page)).toHaveText(`duplicate: ${label}`);
    await first.locator(".catalog-card-name [data-row-open]").click();
    await expect(page).toHaveURL(/\/components\/[\w-]+$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      label ?? "",
    );
  });
});

test.describe("row features in the lanes", () => {
  test("checks select cards across lanes for a bulk action, and the title and Enter open", async ({
    page,
  }) => {
    await openBoard(page);
    await expect(page.locator("[data-board-message]")).toContainText(
      "its place in a column",
    );
    await laneCards(page, "todo").first().locator("[data-select-row]").click();
    await laneCards(page, "done").first().locator("[data-select-row]").click();
    const bar = page.locator("[data-part=board-selection]");
    await expect(bar.locator("[data-selection=rows]")).toHaveText("2 selected");
    await bar.locator("[data-bulk-action]").click();
    await page.locator("[data-bulk-archive]").click();
    const demo = page.locator("[data-demo-action]");
    await expect(demo).toContainText("This is a demo action");
    await expect(demo).toContainText("2 rows by id");
    await demo.getByRole("button", { name: "OK" }).click();
    await laneCards(page, "doing").first().locator("[data-row-open]").click();
    await expect(note(page)).toHaveText(/^Opened /);
    const card = laneCards(page, "review").first();
    await card.focus();
    await page.keyboard.press("Enter");
    await expect(note(page)).toHaveText(
      `Opened ${await card.getAttribute("aria-label")}`,
    );
    await page.keyboard.press("Shift+F10");
    await expect(page.locator("[data-part=row-actions-menu]")).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("Space, the arrows and Space reorder a card within its lane, and the new order is read back", async ({
    page,
  }) => {
    await openBoard(page);
    const [first, second, third] = await laneLabels(page, "todo");
    await laneCards(page, "todo").first().focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await expect
      .poll(() => laneLabels(page, "todo"))
      .toEqual([second, first, third]);
    await switchViewType(page, "Cards");
    await switchViewType(page, "Board");
    await expect
      .poll(() => laneLabels(page, "todo"))
      .toEqual([second, first, third]);
  });

  test("a drag within a lane reorders it", async ({ page }) => {
    await openBoard(page);
    const [first, second] = await laneLabels(page, "done");
    const from = laneCards(page, "done").nth(1);
    const to = laneCards(page, "done").first();
    const start = await from.boundingBox();
    const end = await to.boundingBox();
    if (!start || !end) {
      throw new Error("the cards have no box");
    }
    await page.mouse.move(start.x + start.width / 2, start.y + 6);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + 10, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => (await laneLabels(page, "done")).slice(0, 2))
      .toEqual([second, first]);
  });

  test("a move into another lane takes the place it was dropped at", async ({
    page,
  }) => {
    await openBoard(page);
    const moving = (await laneLabels(page, "todo"))[0];
    const [doingFirst, doingSecond] = await laneLabels(page, "doing");
    await laneCards(page, "todo").first().focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    const expected = [doingFirst, moving, doingSecond];
    await expect.poll(() => laneLabels(page, "doing")).toEqual(expected);
    await switchViewType(page, "Cards");
    await switchViewType(page, "Board");
    await expect.poll(() => laneLabels(page, "doing")).toEqual(expected);
    expect(await laneLabels(page, "todo")).not.toContain(moving);
  });
});
