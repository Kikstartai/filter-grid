import { readFileSync } from "node:fs";

import type { Page } from "@playwright/test";

import { digits, expect, openGrid, test } from "./fixtures";

const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const cell = (page: Page, row: number, field: string) =>
  page.locator(`[data-row="${row}"] [data-field="${field}"]`);

async function textOf(page: Page, row: number, field: string) {
  return ((await cell(page, row, field).textContent()) ?? "").trim();
}

async function expectStockValues(page: Page) {
  const rows = await page.locator(".fg-row[data-row]").count();
  expect(rows).toBeGreaterThan(0);
  for (let row = 0; row < Math.min(rows, 8); row += 1) {
    const price = digits(await textOf(page, row, "price"));
    const stock = digits(await textOf(page, row, "stock"));
    await expect(cell(page, row, "stock_value")).toHaveText(
      USD.format((price * stock) / 100),
    );
  }
}

async function expectAverages(page: Page) {
  for (let row = 0; row < 6; row += 1) {
    const total = digits(await textOf(page, row, "total"));
    const items = digits(await textOf(page, row, "item_count"));
    const average = digits(await textOf(page, row, "average_item"));
    expect(Math.abs(average - total / items)).toBeLessThanOrEqual(0.5);
  }
}

test.describe("calculated columns", () => {
  test("journey 1: the catalog's Stock value column shows price × stock as US dollars on every row", async ({
    page,
  }) => {
    await openGrid(page, "/components");
    await expect(
      page.locator('[data-header="stock_value"] .fg-header-label'),
    ).toHaveText("Stock value");
    await expectStockValues(page);
  });

  test("journey 2: the Stock value header's menu offers no sort, filter or group, and a click on it sorts nothing", async ({
    page,
  }) => {
    await openGrid(page, "/components");
    const header = page.locator('[data-header="stock_value"]');
    await header.hover();
    await page.locator('[data-header-menu="stock_value"]').click();
    const menu = page.locator("[data-part=header-menu]");
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-header-menu-item="pin"]')).toBeVisible();
    await expect(menu.locator('[data-header-menu-item="hide"]')).toBeVisible();
    for (const action of [
      "sort-asc",
      "sort-desc",
      "sort-add",
      "filter",
      "group",
    ]) {
      await expect(
        menu.locator(`[data-header-menu-item="${action}"]`),
      ).toHaveCount(0);
    }
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    const before = await textOf(page, 0, "name");
    await header.locator(".fg-header-label").click();
    await expect(page).not.toHaveURL(/sort=/);
    await expect(header).not.toHaveAttribute("data-sorted", /.+/);
    expect(await textOf(page, 0, "name")).toBe(before);
  });

  test("journey 3: /orders loads with no error and an Avg. item column of total ÷ items", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await expect(
      page.locator("[role=alert]:not(#__next-route-announcer__)"),
    ).toHaveCount(0);
    await expect(
      page.locator('[data-header="average_item"] .fg-header-label'),
    ).toHaveText("Avg. item");
    await expectAverages(page);
  });

  test("journey 5: the list view type's row panel shows the same Avg. item as the table", async ({
    page,
  }) => {
    await openGrid(page, "/orders?sort=created_at.desc");
    const order = await textOf(page, 0, "order_number");
    const average = await textOf(page, 0, "average_item");
    expect(average).not.toBe("");
    await page.locator("[data-view-type=list]").click();
    await expect(page).toHaveURL(/view-type=list/);
    await page.locator("[data-row-open]").first().click();
    const panel = page.locator("[data-part=row-panel]");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(order);
    await expect(
      panel.locator('[data-panel-field="average_item"]'),
    ).toContainText(average);
  });

  test("journey 6: the catalog's CSV export has a Stock value column with the worked-out amounts", async ({
    page,
  }) => {
    await openGrid(page, "/components");
    const name = await textOf(page, 0, "name");
    const price = digits(await textOf(page, 0, "price"));
    const stock = digits(await textOf(page, 0, "stock"));
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("[data-export]:visible").click(),
    ]);
    const lines = readFileSync(await file.path(), "utf8")
      .trimEnd()
      .split("\r\n");
    expect(lines[0]).toBe('﻿"Name","Category","Price","Stock","Stock value"');
    const first = lines.find((line) => line.startsWith(`"${name}",`));
    expect(first?.split(",").at(-1)).toBe(((price * stock) / 100).toFixed(2));
  });
});

test.describe("calculated columns at phone width", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("journey 1: the catalog's Stock value column shows price × stock as US dollars on every row", async ({
    page,
  }) => {
    await openGrid(page, "/components");
    await expectStockValues(page);
  });
});
