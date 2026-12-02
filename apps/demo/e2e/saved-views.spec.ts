import type { Page } from "@playwright/test";

import { expect, openGrid, test } from "./fixtures";

function trigger(page: Page) {
  return page.locator("[data-part=saved-views-trigger]");
}

function panel(page: Page) {
  return page.locator("[data-part=saved-views]");
}

function row(page: Page, name: string) {
  return panel(page).locator(`[data-saved-layout="${name}"]`);
}

function modified(page: Page) {
  return trigger(page).locator("[data-layout-modified]");
}

async function openPanel(page: Page) {
  if (!(await panel(page).isVisible())) {
    await trigger(page).click();
  }
  await expect(panel(page)).toBeVisible();
}

async function closePanel(page: Page) {
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
}

async function saveAs(page: Page, name: string) {
  await openPanel(page);
  const form = panel(page).locator(".qg-saved-views-save");
  await form.locator("[data-layout-name]").fill(name);
  await form.locator("[data-layout-submit]").click();
}

test("save, change, save over and apply a view", async ({ page }) => {
  await openGrid(page, "/orders");
  await openPanel(page);
  await expect(panel(page)).toContainText("No saved views yet.");
  await saveAs(page, "Lists");
  await expect(row(page, "Lists")).toBeVisible();
  await expect(trigger(page).locator("[data-layout-applied]")).toHaveText(
    "Lists",
  );
  await expect(modified(page)).toHaveCount(0);
  await closePanel(page);

  await page.locator("[data-part=layout-switch] [data-layout=list]").click();
  await expect(page).toHaveURL(/layout=list/);
  await expect(modified(page)).toBeVisible();
  await openPanel(page);
  await panel(page).locator("[data-layout-save-over]").click();
  await expect(modified(page)).toHaveCount(0);
  await closePanel(page);

  await page.locator("[data-part=layout-switch] [data-layout=grid]").click();
  await expect(page).not.toHaveURL(/layout=list/);
  await saveAs(page, "Table");
  await expect(trigger(page).locator("[data-layout-applied]")).toHaveText(
    "Table",
  );
  await row(page, "Lists").locator("[data-layout-apply]").click();
  await expect(page).toHaveURL(/layout=list/);
  await expect(trigger(page).locator("[data-layout-applied]")).toHaveText(
    "Lists",
  );
  await expect(
    row(page, "Lists").locator("[data-layout-apply]"),
  ).toHaveAttribute("aria-pressed", "true");

  await page.goBack();
  await expect(page).not.toHaveURL(/layout=list/);

  await page.reload();
  await expect(trigger(page).locator("[data-layout-applied]")).toHaveText(
    "Table",
  );
});

test("a column change marks the view modified", async ({ page }) => {
  await openGrid(page, "/orders");
  await saveAs(page, "All columns");
  await closePanel(page);
  await page.locator("[data-part=columns-menu-trigger]").click();
  await page.locator('[data-column-toggle="customer_name"]').click();
  await page.keyboard.press("Escape");
  await expect(modified(page)).toBeVisible();
  await openPanel(page);
  await row(page, "All columns").locator("[data-layout-apply]").click();
  await expect(modified(page)).toHaveCount(0);
  await expect(
    page.locator('.qg-cell[data-field="customer_name"]').first(),
  ).toBeVisible();
});

test("rename, refuse a taken name, and delete", async ({ page }) => {
  await openGrid(page, "/orders");
  await saveAs(page, "First");
  await saveAs(page, "Second");
  await saveAs(page, "second");
  await expect(panel(page).locator(".qg-saved-views-problem")).toHaveText(
    "A view with that name already exists.",
  );

  await row(page, "First").locator("[data-layout-rename]").click();
  const rename = row(page, "First").locator(".qg-saved-view-rename");
  await rename.locator("[data-layout-name]").fill("SECOND");
  await rename.locator("[data-layout-submit]").click();
  await expect(rename.locator(".qg-saved-views-problem")).toBeVisible();
  await rename.locator("[data-layout-name]").fill("Renamed");
  await rename.locator("[data-layout-submit]").click();
  await expect(row(page, "Renamed")).toBeVisible();
  await expect(row(page, "First")).toHaveCount(0);

  await row(page, "Second").locator("[data-layout-delete]").click();
  await expect(row(page, "Second")).toHaveCount(0);
  await expect(trigger(page).locator("[data-layout-applied]")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("filter-grid:orders:views")),
    )
    .not.toContain("Second");
  await page.reload();
  await openPanel(page);
  await expect(row(page, "Renamed")).toBeVisible();
  await expect(row(page, "Second")).toHaveCount(0);
});
