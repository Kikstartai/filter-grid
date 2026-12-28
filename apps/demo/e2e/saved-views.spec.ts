import type { Page } from "@playwright/test";

import {
  countValue,
  digits,
  expect,
  openGrid,
  pick,
  pills,
  test,
} from "./fixtures";

function trigger(page: Page) {
  return page.locator("[data-part=saved-views-trigger]");
}

function panel(page: Page) {
  return page.locator("[data-part=saved-views]");
}

function row(page: Page, name: string) {
  return panel(page).locator(`[data-saved-view="${name}"]`);
}

function modified(page: Page) {
  return trigger(page).locator("[data-view-modified]");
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
  const form = panel(page).locator(".fg-saved-views-save");
  await form.locator("[data-view-name]").fill(name);
  await form.locator("[data-view-submit]").click();
}

test("save, change, save over and apply a view", async ({ page }) => {
  await openGrid(page, "/orders");
  await openPanel(page);
  await expect(panel(page)).not.toContainText("No saved views yet.");
  await saveAs(page, "Lists");
  await expect(row(page, "Lists")).toBeVisible();
  await expect(trigger(page).locator("[data-view-applied]")).toHaveText(
    "Lists",
  );
  await expect(modified(page)).toHaveCount(0);
  await closePanel(page);

  await page
    .locator("[data-part=view-type-switch] [data-view-type=cards]")
    .click();
  await expect(page).toHaveURL(/view-type=cards/);
  await expect(modified(page)).toBeVisible();
  await openPanel(page);
  await panel(page).locator("[data-view-save-over]").click();
  await expect(modified(page)).toHaveCount(0);
  await closePanel(page);

  await page
    .locator("[data-part=view-type-switch] [data-view-type=table]")
    .click();
  await expect(page).not.toHaveURL(/view-type=cards/);
  await saveAs(page, "Table");
  await expect(trigger(page).locator("[data-view-applied]")).toHaveText(
    "Table",
  );
  await row(page, "Lists").locator("[data-view-apply]").click();
  await expect(page).toHaveURL(/view-type=cards/);
  await expect(trigger(page).locator("[data-view-applied]")).toHaveText(
    "Lists",
  );
  await expect(row(page, "Lists").locator("[data-view-apply]")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.goBack();
  await expect(page).not.toHaveURL(/view-type=cards/);

  await page.reload();
  await expect(trigger(page).locator("[data-view-applied]")).toHaveText(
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
  await row(page, "All columns").locator("[data-view-apply]").click();
  await expect(modified(page)).toHaveCount(0);
  await expect(
    page.locator('.fg-cell[data-field="customer_name"]').first(),
  ).toBeVisible();
});

test("rename, refuse a taken name, and delete", async ({ page }) => {
  await openGrid(page, "/orders");
  await saveAs(page, "First");
  await saveAs(page, "Second");
  await saveAs(page, "second");
  await expect(panel(page).locator(".fg-saved-views-problem")).toHaveText(
    "A view with that name already exists.",
  );

  await row(page, "First").locator("[data-view-rename]").click();
  const rename = row(page, "First").locator(".fg-saved-view-rename");
  await rename.locator("[data-view-name]").fill("SECOND");
  await rename.locator("[data-view-submit]").click();
  await expect(rename.locator(".fg-saved-views-problem")).toBeVisible();
  await rename.locator("[data-view-name]").fill("Renamed");
  await rename.locator("[data-view-submit]").click();
  await expect(row(page, "Renamed")).toBeVisible();
  await expect(row(page, "First")).toHaveCount(0);

  await row(page, "Second").locator("[data-view-delete]").click();
  await expect(row(page, "Second")).toHaveCount(0);
  await expect(trigger(page).locator("[data-view-applied]")).toHaveCount(0);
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

function preset(page: Page, label: string) {
  return panel(page).locator(
    `[data-preset-view="${label}"] [data-preset-apply]`,
  );
}

function applied(page: Page) {
  return trigger(page).locator("[data-view-applied]");
}

async function readCount(page: Page): Promise<number> {
  await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
  return digits((await countValue(page).getAttribute("data-count")) ?? "");
}

test("journey 1: the presets are listed above the saved views, and Large orders filters the grid", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  const all = await readCount(page);
  await trigger(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator("[data-preset-view]")).toHaveText([
    "Unassigned",
    "Large orders",
  ]);
  await expect(panel(page)).not.toContainText("No saved views yet.");
  await expect(panel(page).locator("[data-view-rename]")).toHaveCount(0);
  await expect(panel(page).locator("[data-view-delete]")).toHaveCount(0);
  await preset(page, "Large orders").click();
  await expect(preset(page, "Large orders")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(trigger(page)).toHaveText(/^Views\s*Large orders$/);
  await expect(page).toHaveURL(/f\.total\.gte=50000/);
  await expect(page).toHaveURL(/sort=total\.desc/);
  await expect.poll(() => readCount(page)).toBeLessThan(all);
  await closePanel(page);
  const first = page.locator('.fg-cell[data-field="total"]').first();
  await expect(first).toBeVisible();
  expect(digits((await first.textContent()) ?? "")).toBeGreaterThanOrEqual(
    50000,
  );
});

test("journey 2: a filter change marks the preset Modified and removing it clears that", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await openPanel(page);
  await preset(page, "Large orders").click();
  await expect(page).toHaveURL(/f\.total\.gte=50000/);
  await closePanel(page);
  await pick(page, "region", "gauteng");
  await expect(modified(page)).toBeVisible();
  await pills(page).locator('[data-pill-remove="region"]').click();
  await expect(page).not.toHaveURL(/f\.region/);
  await expect(modified(page)).toHaveCount(0);
  await expect(applied(page)).toHaveText("Large orders");
});

test("journey 2b: a column change never marks a preset Modified", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await openPanel(page);
  await preset(page, "Unassigned").click();
  await expect(page).toHaveURL(/f\.assignee\.in=_empty/);
  await closePanel(page);
  await page.locator("[data-part=columns-menu-trigger]").click();
  await page.locator('[data-column-toggle="customer_name"]').click();
  await page.keyboard.press("Escape");
  await expect(applied(page)).toHaveText("Unassigned");
  await expect(modified(page)).toHaveCount(0);
});

test("journey 3: Back after a preset returns to the state before it, with no preset pressed", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await pick(page, "region", "gauteng");
  const before = page.url();
  await openPanel(page);
  await preset(page, "Unassigned").click();
  await expect(page).toHaveURL(/f\.assignee\.in=_empty/);
  await closePanel(page);
  await page.goBack();
  await expect(page).toHaveURL(before);
  await expect(applied(page)).toHaveCount(0);
  await openPanel(page);
  await expect(preset(page, "Unassigned")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("journey 4: saving the current view from a modified preset makes an ordinary saved view", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await openPanel(page);
  await preset(page, "Large orders").click();
  await closePanel(page);
  await pick(page, "region", "gauteng");
  await expect(modified(page)).toBeVisible();
  await openPanel(page);
  await expect(panel(page).locator("[data-view-save-over]")).toHaveCount(0);
  const name = panel(page).locator(".fg-saved-views-save [data-view-name]");
  await name.click();
  await page.keyboard.type("Big EU");
  await page.keyboard.press("Enter");
  await expect(row(page, "Big EU")).toBeVisible();
  await expect(
    row(page, "Big EU").locator("[data-view-apply]"),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(applied(page)).toHaveText("Big EU");
  await expect(modified(page)).toHaveCount(0);
  await expect(
    panel(page).locator("[data-preset-view] [data-view-rename]"),
  ).toHaveCount(0);
  await expect(
    panel(page).locator("[data-preset-view] [data-view-delete]"),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("filter-grid:orders:views")),
    )
    .not.toContain("Large orders");
});

test("journey 5: a hard load of a URL equal to a preset's query opens with that preset applied", async ({
  freshContext,
}) => {
  const page = await freshContext.newPage();
  await openGrid(page, "/orders?f.assignee.in=_empty");
  await expect(applied(page)).toHaveText("Unassigned");
  await expect(modified(page)).toHaveCount(0);
});

test("journey 5b: a hard load of a URL equal to a saved view opens with that view applied", async ({
  page,
  freshContext,
}) => {
  await openGrid(page, "/orders?f.assignee.in=_empty&sort=total.desc");
  await saveAs(page, "No owner, biggest");
  await expect(applied(page)).toHaveText("No owner, biggest");
  const url = page.url();
  const stored = await page.evaluate(() =>
    localStorage.getItem("filter-grid:orders:views"),
  );
  // The script also runs on the new page's about:blank, which has no storage.
  await freshContext.addInitScript((views) => {
    if (location.protocol.startsWith("http")) {
      localStorage.setItem("filter-grid:orders:views", views ?? "[]");
    }
  }, stored);
  const second = await freshContext.newPage();
  await openGrid(second, url);
  await expect(applied(second)).toHaveText("No owner, biggest");
  await expect(modified(second)).toHaveCount(0);
});
