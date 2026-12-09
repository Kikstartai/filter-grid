import { readFileSync } from "node:fs";

import type { Page } from "@playwright/test";

import { expect, loaded, openGrid, pick, test } from "./fixtures";

const EXPORT_ROUTE = "**/api/orders/export?**";

async function shownCount(page: Page): Promise<number> {
  await expect(loaded(page)).toBeAttached();
  return Number(await loaded(page).getAttribute("data-value"));
}

async function exportFile(page: Page) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("[data-export]:visible").click(),
  ]);
  const lines = readFileSync(await file.path(), "utf8")
    .trimEnd()
    .split("\r\n");
  return { name: file.suggestedFilename(), lines };
}

async function narrowOrders(page: Page) {
  await pick(page, "status_code", "failed");
  await pick(page, "channel", "phone");
}

test.describe("export", () => {
  test("journey 1: a narrowed orders grid says it is exporting, then downloads its rows in the visible columns", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await narrowOrders(page);
    const count = await shownCount(page);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(1000);
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(EXPORT_ROUTE, async (route) => {
      await gate;
      await route.continue();
    });
    const button = page.locator("[data-export]:visible");
    const downloaded = page.waitForEvent("download");
    await button.click();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button).toContainText("Exporting…");
    release();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe("orders.csv");
    const lines = readFileSync(await file.path(), "utf8")
      .trimEnd()
      .split("\r\n");
    expect(lines[0]).toMatch(
      /^﻿"Order","Created","Status","Customer","Total","Region","Channel","Items"/,
    );
    expect(lines).toHaveLength(count + 1);
    for (const line of lines.slice(1)) {
      expect(line).toContain(',"Failed",');
      expect(line).toContain(',"Phone",');
    }
    await expect(button).not.toHaveAttribute("aria-busy");
  });

  test("journey 2: the whole orders table downloads nothing and says why", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    let downloads = 0;
    page.on("download", () => {
      downloads += 1;
    });
    await page.locator("[data-export]:visible").click();
    await expect(page.locator("[data-export-error]:visible")).toHaveText(
      /^More than 1.000 rows match\. Narrow the filters to export them\.$/,
    );
    expect(downloads).toBe(0);
  });

  test("journey 3: a client grid downloads its filtered rows from memory", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    await pick(page, "team", "growth");
    const count = await shownCount(page);
    const { name, lines } = await exportFile(page);
    expect(name).toBe("tasks.csv");
    expect(lines).toHaveLength(count + 1);
    expect(lines[0]).toMatch(/^﻿"Task","Title","Status","Team"/);
    for (const line of lines.slice(1)) {
      expect(line).toContain(',"Growth",');
    }
  });

  test("journey 4: a column hidden on orders is absent from the file", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-part=columns-menu-trigger]").click();
    await page.locator('[data-column-toggle="region"]').click();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-header=region]")).toHaveCount(0);
    await narrowOrders(page);
    const { lines } = await exportFile(page);
    expect(lines[0]).toContain('"Channel"');
    expect(lines[0]).not.toContain('"Region"');
  });

  test("journey 5: a server grid without an application export shows no Export button", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(
      page.locator("[data-part=paged-items] > li").first(),
    ).toBeVisible();
    await expect(page.locator("[data-export]")).toHaveCount(0);
  });
});
