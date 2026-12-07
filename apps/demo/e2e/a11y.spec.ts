import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { bar, expect, open, openGrid, test } from "./fixtures";

const BLOCKING = new Set(["serious", "critical"]);
const SELECT_CELL_ROLE =
  "aria-required-children: the table's row select cell (qg-select-cell in data-grid.tsx) has no gridcell role";

async function expectAccessible(page: Page, include?: string) {
  const builder = new AxeBuilder({ page });
  if (include) {
    builder.include(include);
  }
  const { violations } = await builder.analyze();
  const blocking = violations
    .filter((violation) => BLOCKING.has(violation.impact ?? ""))
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    }));
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
}

test("the table layout has no serious accessibility violations", async ({
  page,
}) => {
  test.fail(true, SELECT_CELL_ROLE);
  await openGrid(page, "/orders?layout=table");
  await expectAccessible(page);
});

test("the list layout has no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/orders?layout=list");
  await expectAccessible(page);
});

test("the board layout has no serious accessibility violations", async ({
  page,
}) => {
  await open(page, "/orders?layout=board");
  await expect(page.locator("[data-column] [data-card]").first()).toBeVisible();
  await expectAccessible(page);
});

test("an open field filter menu has no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/orders?layout=list");
  await bar(page).locator("[data-filter=status_code]").click();
  await expect(page.locator("[data-option=paid]")).toBeVisible();
  await expectAccessible(page);
});

test("an open column header menu has no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await page.locator("[data-header=total]").hover();
  await page.locator("[data-header-menu=total]").click();
  await expect(page.locator("[data-part=header-menu]")).toBeVisible();
  await expectAccessible(page, "[data-part=header-menu]");
});

test("Edit mode has no serious accessibility violations", async ({ page }) => {
  test.fail(true, SELECT_CELL_ROLE);
  await openGrid(page, "/editing");
  await page.locator("[data-edit-start]").click();
  await expect(page.locator("[data-part=edit-bar]")).toBeVisible();
  await expectAccessible(page);
});

test("the right-to-left page has no serious accessibility violations", async ({
  page,
}) => {
  test.fail(true, SELECT_CELL_ROLE);
  await openGrid(page, "/rtl");
  await expectAccessible(page);
});
