import type { Locator, Page } from "@playwright/test";

import { expect, openGrid, test } from "./fixtures.ts";

const option = (page: Page, name: string) => page.getByRole("radio", { name });
const tip = (page: Page) => page.getByRole("tooltip");
const checks = (page: Page) =>
  page.getByRole("checkbox", { name: "Select row" });
const selected = (page: Page) => page.locator("[data-selection=rows]");
const ticked = (page: Page) =>
  page.locator('[data-select-row][aria-checked="true"]');

function readTicked(page: Page): Promise<string[]> {
  return ticked(page).evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-select-row") ?? "").sort(),
  );
}

test.describe("the view type switch", () => {
  test("each icon names itself on hover and on keyboard focus", async ({
    page,
  }) => {
    await openGrid(page, "/table");
    await expect(tip(page)).toBeHidden();
    await option(page, "List").hover();
    await expect(tip(page)).toHaveText("List");
    await page.mouse.move(0, 0);
    await expect(tip(page)).toBeHidden();
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("Tab");
    await expect(option(page, "Table")).toBeFocused();
    await expect(tip(page)).toHaveText("Table");
    await page.keyboard.press("ArrowRight");
    await expect(option(page, "List")).toBeChecked();
    await expect(tip(page)).toHaveText("List");
    await expect(page.locator("[data-part=list]")).toBeVisible();
  });

  test("a screen reader hears the group, four names and the one that is on", async ({
    page,
  }) => {
    await openGrid(page, "/cards");
    await expect(page.locator("[data-part=view-type-switch]"))
      .toMatchAriaSnapshot(`
      - radiogroup "View type":
        - radio "Table"
        - radio "List"
        - radio "Cards" [checked]
        - radio "Board"
    `);
  });
});

test("ticked rows stay ticked through every view type, and a new query clears them", async ({
  page,
}) => {
  await openGrid(page, "/table");
  await checks(page).nth(0).click();
  await checks(page).nth(1).click();
  const ids = await readTicked(page);
  expect(ids).toHaveLength(2);
  for (const name of ["Cards", "Board", "List", "Table"]) {
    await option(page, name).click();
    await expect(option(page, name)).toBeChecked();
    await expect(selected(page)).toHaveText("2 selected");
    await expect.poll(() => readTicked(page)).toEqual(ids);
  }
  await page.getByRole("searchbox").fill("Apple");
  await expect(ticked(page)).toHaveCount(0);
});

test("a range started in one view type goes on in the next", async ({
  page,
}) => {
  await openGrid(page, "/list");
  await checks(page).nth(0).click();
  await option(page, "Cards").click();
  await expect(page.locator("[data-part=cards]")).toBeVisible();
  await checks(page)
    .nth(3)
    .click({ modifiers: ["Shift"] });
  await expect(selected(page)).toHaveText("4 selected");
});

test.describe("the list", () => {
  const rows = (page: Page) => page.locator("[data-part=list] [data-card]");
  const actions = (row: Locator) => row.locator("[data-row-actions]");
  const opacity = (locator: Locator) =>
    locator.evaluate((el) => getComputedStyle(el).opacity);

  test("a row is one line of icon, title and end values, about 44px tall", async ({
    page,
  }) => {
    await openGrid(page, "/list");
    const row = rows(page).first();
    await expect(row).toContainText("Apple 1");
    const box = await row.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(40);
    expect(box?.height).toBeLessThanOrEqual(48);
    await expect(row).toMatchAriaSnapshot(`
      - article "Apple 1":
        - checkbox "Select row"
        - button "Apple 1"
        - term: "Owner:"
        - definition: Ayanda
        - term: "Due:"
        - definition: Jan 1, 2026
        - button "Actions for Apple 1"
    `);
  });

  test("the select all box stands in one column with the row boxes", async ({
    page,
  }) => {
    await openGrid(page, "/list");
    const all = await page.locator("[data-select-all]").boundingBox();
    const one = await checks(page).first().boundingBox();
    expect(
      Math.abs(
        (all?.x ?? 0) +
          (all?.width ?? 0) / 2 -
          (one?.x ?? 0) -
          (one?.width ?? 0) / 2,
      ),
    ).toBeLessThanOrEqual(1);
  });

  test("the end values line up down the list, and none breaks onto a second line", async ({
    page,
  }) => {
    await openGrid(page, "/list");
    const ends = await page
      .locator(".fg-list-value:last-child")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
    expect(ends.length).toBeGreaterThan(5);
    expect(new Set(ends).size).toBe(1);
    const heights = await rows(page).evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height),
    );
    expect(Math.max(...heights)).toBeLessThanOrEqual(48);
  });

  test("the actions button shows on hover, on focus and while its menu is open, and moves nothing", async ({
    page,
  }) => {
    await openGrid(page, "/list");
    const row = rows(page).nth(1);
    const title = row.locator(".fg-list-title");
    const before = await title.boundingBox();
    expect(await opacity(actions(row))).toBe("0");
    await row.hover();
    expect(await opacity(actions(row))).toBe("1");
    await actions(row).click();
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
    await page.mouse.move(0, 0);
    expect(await opacity(actions(row))).toBe("1");
    expect(await title.boundingBox()).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
  });

  test("a press anywhere on a row opens it, and one on its box or its actions does not", async ({
    page,
  }) => {
    await openGrid(page, "/list");
    const opened = () => page.evaluate(() => window.openedTitle ?? null);
    const row = rows(page).nth(1);
    await row.getByRole("checkbox").click();
    await actions(row).click();
    await page.keyboard.press("Escape");
    expect(await opened()).toBeNull();
    const box = await row.boundingBox();
    await row.click({
      position: { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) - 3 },
    });
    await expect.poll(opened).toBe(await row.getAttribute("aria-label"));
  });

  test("Up and Down move, Space ticks and Shift+F10 opens the actions", async ({
    page,
  }) => {
    await openGrid(page, "/list");
    await rows(page).first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(rows(page).nth(1)).toBeFocused();
    expect(await opacity(actions(rows(page).nth(1)))).toBe("1");
    expect(await opacity(actions(rows(page).first()))).toBe("0");
    await page.keyboard.press("Space");
    await expect(checks(page).nth(1)).toBeChecked();
    await page.keyboard.press("ArrowUp");
    await expect(rows(page).first()).toBeFocused();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(rows(page).first()).toBeFocused();
  });

  test("in a narrow container the end values go under the title, which is never cut", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openGrid(page, "/list");
    const row = rows(page).first();
    const title = await row.locator(".fg-list-title").boundingBox();
    const end = await row.locator(".fg-list-end").boundingBox();
    expect(end?.y).toBeGreaterThanOrEqual(
      (title?.y ?? 0) + (title?.height ?? 0),
    );
    expect(end?.x).toBeCloseTo(title?.x ?? 0, 0);
  });

  for (const width of [375, 1280]) {
    test(`a title too long for its line wraps at ${width}px and pushes the next row down`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 812 });
      await openGrid(page, "/list");
      const row = rows(page).first();
      const title = row.locator(".fg-list-title");
      const line = (await title.boundingBox())?.height ?? 0;
      await title.locator("bdi").evaluate((el) => {
        el.textContent = "A title that goes on and on ".repeat(10);
      });
      await expect
        .poll(async () => (await title.boundingBox())?.height)
        .toBeGreaterThan(line * 1.8);
      expect(
        await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      await expect
        .poll(async () => {
          const own = await row.boundingBox();
          const next = await rows(page).nth(1).boundingBox();
          return (next?.y ?? 0) - ((own?.y ?? 0) + (own?.height ?? 0));
        })
        .toBeGreaterThanOrEqual(-1);
    });
  }

  test("right to left puts the title at the right and the end values at the left", async ({
    page,
  }) => {
    await openGrid(page, "/list");
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });
    const row = rows(page).first();
    const title = await row.locator(".fg-list-title").boundingBox();
    const end = await row.locator(".fg-list-end").boundingBox();
    expect(title?.x).toBeGreaterThan(end?.x ?? Infinity);
  });
});
