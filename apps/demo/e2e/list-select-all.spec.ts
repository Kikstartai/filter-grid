import type { Page } from "@playwright/test";

import { expect, open, test } from "./fixtures";

const box = (page: Page) =>
  page.getByRole("checkbox", { name: "Select all loaded rows" });
const checks = (page: Page) => page.locator("[data-card] [data-select-row]");
const bar = (page: Page) =>
  page.locator("[data-part=list-selection], [data-part=cards-selection]");

for (const viewType of ["list", "cards"]) {
  const openAndSelectAll = async (page: Page) => {
    await open(page, `/orders?view-type=${viewType}&f.region.in=gauteng`);
    await expect(checks(page).first()).toBeVisible();
    await box(page).click();
  };

  test(`journey 1: in the orders ${viewType}, the box ticks every loaded row and the bar shows the count`, async ({
    page,
  }) => {
    await openAndSelectAll(page);
    await expect(box(page)).toBeChecked();
    await expect(bar(page).getByRole("status")).toHaveText("500 selected");
    await expect(
      page.locator('[data-card] [data-select-row][aria-checked="false"]'),
    ).toHaveCount(0);
  });

  test(`journey 2: in the ${viewType}, unticking one row leaves the box partly on`, async ({
    page,
  }) => {
    await openAndSelectAll(page);
    await checks(page).first().click();
    await expect(box(page)).toHaveAttribute("aria-checked", "mixed");
    await expect(bar(page).getByRole("status")).toHaveText("499 selected");
  });

  test(`journey 3: in the ${viewType}, everything loaded, then everything that matches, sends a bulk action the query`, async ({
    page,
  }) => {
    await openAndSelectAll(page);
    await bar(page)
      .getByRole("button", { name: /^Select all .+ that match$/ })
      .click();
    await expect(bar(page).getByRole("status")).toHaveText(
      /^All .+ rows that match are selected/,
    );
    await expect(box(page)).toBeChecked();
    await bar(page).getByRole("button", { name: "Bulk actions" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const demo = page.locator("[data-demo-action]");
    await expect(demo).toContainText(
      'every row matching "f.region.in=gauteng"',
    );
    await demo.getByRole("button", { name: "OK" }).click();
    await expect(bar(page)).toBeHidden();
    await expect(box(page)).not.toBeChecked();
  });
}
