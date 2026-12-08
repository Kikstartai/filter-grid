import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";

import { listCatalogRows } from "../src/core/catalog/catalog-grid-def";

import { expect, open, openGrid, test } from "./fixtures";

const ITEM_PATH = /\/components\/[\w-]+$/;
const WIDTHS = [1500, 800, 375];

function rowLink(page: Page, row: number): Locator {
  return page.locator(`[data-row="${row}"]`).getByRole("link");
}

async function markDocument(page: Page) {
  await page.evaluate(() => Object.assign(window, { qgSameDocument: true }));
}

async function expectSameDocument(page: Page) {
  expect(await page.evaluate(() => "qgSameDocument" in window)).toBe(true);
}

async function expectItemPage(page: Page, name: string) {
  await expect(page).toHaveURL(ITEM_PATH);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

async function expectNothingClipped(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const clipped = await page
    .locator("h1, .catalog-item-fields dt, .catalog-item-fields dd, a")
    .evaluateAll((els) =>
      els
        .filter((el) => el.checkVisibility())
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent),
    );
  expect(clipped).toEqual([]);
}

test.describe("row links on /components", () => {
  test("journey 1: a click on a table row's name opens its page in the same document, and Back to the catalog returns", async ({
    page,
  }) => {
    await openGrid(page, "/components");
    const link = rowLink(page, 0);
    const name = (await link.textContent()) ?? "";
    await markDocument(page);
    await link.click();
    await expectItemPage(page, name);
    await expectSameDocument(page);
    await expect(page.locator("[data-catalog-field=category]")).not.toBeEmpty();
    await expect(page.locator("[data-catalog-field=price]")).toHaveText(/^\$/);
    await page.getByRole("link", { name: "Back to the catalog" }).click();
    await expect(page).toHaveURL(/\/components$/);
    await expect(rowLink(page, 0)).toBeVisible();
    await expectSameDocument(page);
  });

  test("journey 2: in the list, a click on the first card's title opens its page in the same document", async ({
    page,
  }) => {
    await openGrid(page, "/components");
    await page
      .getByRole("radiogroup", { name: "Layout" })
      .getByRole("radio", { name: "List" })
      .click();
    const first = page.locator("[data-part=list] [data-card]").first();
    const link = first.getByRole("link");
    const name = (await first.getAttribute("aria-label")) ?? "";
    await markDocument(page);
    await link.click();
    await expectItemPage(page, name);
    await expectSameDocument(page);
  });

  test("journey 3: Tab to the table, ArrowDown, Enter opens the second row's page", async ({
    page,
  }) => {
    await openGrid(page, "/components");
    const name = (await rowLink(page, 1).textContent()) ?? "";
    await markDocument(page);
    for (let tab = 0; tab < 30; tab += 1) {
      await page.keyboard.press("Tab");
      const inGrid = await page.evaluate(
        () => document.activeElement?.closest("[data-row]") !== null,
      );
      if (inGrid) {
        break;
      }
    }
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expectItemPage(page, name);
    await expectSameDocument(page);
  });

  for (const how of ["Control", "middle"] as const) {
    test(`journey 4: a ${how} click opens the row's page in a new tab and leaves the grid`, async ({
      page,
      context,
    }) => {
      await openGrid(page, "/components");
      const link = rowLink(page, 0);
      const href = (await link.getAttribute("href")) ?? "";
      const opened = context.waitForEvent("page");
      await (how === "Control"
        ? link.click({ modifiers: ["ControlOrMeta"] })
        : link.click({ button: "middle" }));
      const tab = await opened;
      await expect(tab).toHaveURL(new RegExp(`${href}$`));
      await expect(page).toHaveURL(/\/components$/);
      await expect(rowLink(page, 0)).toBeVisible();
    });
  }
});

test.describe("the catalog item page", () => {
  const [first] = listCatalogRows();

  test("journey 6: an unknown id is the not-found page", async ({ page }) => {
    const response = await page.goto("/components/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Page not found",
    );
  });

  test("it has no serious accessibility violations", async ({ page }) => {
    await open(page, `/components/${String(first.id)}`);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const blocking = violations.filter((violation) =>
      ["serious", "critical"].includes(violation.impact ?? ""),
    );
    expect(blocking.map((violation) => violation.id)).toEqual([]);
  });

  for (const width of WIDTHS) {
    test(`nothing is clipped at ${width}px on the grid and the item page`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 812 });
      await openGrid(page, "/components");
      await expect(page.locator("[data-row-open]").first()).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await open(page, `/components/${String(first.id)}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        String(first.name),
      );
      await expectNothingClipped(page);
    });
  }
});

test.describe("the catalog's row menu", () => {
  test("Open in a card's menu goes to the same page as its title", async ({
    page,
  }) => {
    await openGrid(page, "/components?layout=list");
    const first = page.locator("[data-part=list] [data-card]").first();
    const name = (await first.getAttribute("aria-label")) ?? "";
    await markDocument(page);
    await first.locator("[data-row-actions]").click();
    await page
      .locator("[data-part=row-actions-menu]")
      .getByText("Open", { exact: true })
      .click();
    await expectItemPage(page, name);
    await expectSameDocument(page);
  });

  test("the rows on screen send no prefetch request", async ({ page }) => {
    const items: string[] = [];
    page.on("request", (request) => {
      if (/\/components\/[\w-]+/.test(new URL(request.url()).pathname)) {
        items.push(request.url());
      }
    });
    await openGrid(page, "/components");
    await expect(rowLink(page, 5)).toBeVisible();
    await page.mouse.wheel(0, 600);
    await page.waitForLoadState("networkidle");
    expect(items).toEqual([]);
  });
});
