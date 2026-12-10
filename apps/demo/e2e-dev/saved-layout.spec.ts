import { expect, open, test } from "../e2e/fixtures";

const SAVED = {
  "filter-grid:tasks:columns": [
    { key: "title", width: 390, pinned: true },
    { key: "team", visible: false },
  ],
  "filter-grid:orders:columns": [
    { key: "order_number" },
    { key: "customer_name" },
  ],
  "filter-grid:orders:sidebar": false,
  "filter-grid:orders:row-panel": { width: 560, expanded: false },
};

test("a saved layout, and then its styles painted before hydration, hydrate and navigate with no warning or mismatch", async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning" || message.type() === "error") {
      warnings.push(message.text());
    }
  });
  await open(page, "/memory");
  await page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(key, JSON.stringify(value));
    }
  }, SAVED);
  for (const pass of ["stored", "painted by the script"]) {
    for (const path of ["/memory", "/orders", "/parts/sidebar"]) {
      await open(page, path);
      await page.waitForLoadState("networkidle");
    }
    expect(warnings, pass).toEqual([]);
  }
  await expect(page.locator("aside.fg-sidebar")).toHaveCount(0);
  await open(page, "/memory");
  await expect(page.locator("[data-header=title]")).toHaveAttribute(
    "data-pinned",
    "",
  );
  await expect(page.locator("[data-header=team]")).toHaveCount(0);
  await page.locator('a[href="/"]').first().click();
  await page.locator('a[href="/orders"]').first().click();
  await expect(page.locator("[data-header]").nth(1)).toHaveAttribute(
    "data-header",
    "customer_name",
  );
  expect(warnings).toEqual([]);
});
