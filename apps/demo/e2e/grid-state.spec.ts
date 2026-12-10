import type { Page } from "@playwright/test";

import {
  closeFilter,
  expect,
  expectNoSidewaysScroll,
  open,
  openFilter,
  openGrid,
  pills,
  test,
} from "./fixtures";

const viewsTrigger = (page: Page) =>
  page.locator("[data-part=saved-views-trigger]");
const viewsPanel = (page: Page) => page.locator("[data-part=saved-views]");
const customerCell = (page: Page) =>
  page.locator('.fg-cell[data-field="customer_name"]').first();

async function hideCustomer(page: Page) {
  await page.locator("[data-part=columns-menu-trigger]").click();
  await page.locator('[data-column-toggle="customer_name"]').click();
  await page.keyboard.press("Escape");
  await expect(customerCell(page)).toHaveCount(0);
}

test("journey 3: a view saved with a Status filter and a hidden column brings both back, not Modified", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  const panel = await openFilter(page, "status_code");
  await panel.locator('[data-option="paid"]').click();
  await expect(page).toHaveURL(/f\.status_code\.in=paid/);
  await closeFilter(page);
  await hideCustomer(page);

  await viewsTrigger(page).click();
  const form = viewsPanel(page).locator(".fg-saved-views-save");
  await form.locator("[data-view-name]").fill("Mine");
  await form.locator("[data-view-submit]").click();
  await expect(viewsTrigger(page).locator("[data-view-applied]")).toHaveText(
    "Mine",
  );
  await page.keyboard.press("Escape");

  await pills(page).locator("[data-pills-clear]").click();
  await expect(page).not.toHaveURL(/f\.status_code/);
  await page.locator("[data-part=columns-menu-trigger]").click();
  await page.locator("[data-columns-reset]").click();
  await page.keyboard.press("Escape");
  await expect(customerCell(page)).toBeVisible();
  await expect(
    viewsTrigger(page).locator("[data-view-modified]"),
  ).toBeVisible();

  await viewsTrigger(page).click();
  await viewsPanel(page)
    .locator('[data-saved-view="Mine"] [data-view-apply]')
    .click();
  await expect(page).toHaveURL(/f\.status_code\.in=paid/);
  await expect(customerCell(page)).toHaveCount(0);
  await expect(viewsTrigger(page).locator("[data-view-applied]")).toHaveText(
    "Mine",
  );
  await expect(viewsTrigger(page).locator("[data-view-modified]")).toHaveCount(
    0,
  );
});

test("journey 4: Back after adding a filter removes it and drops its key from the address", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  const panel = await openFilter(page, "status_code");
  await panel.locator('[data-option="paid"]').click();
  await expect(page).toHaveURL(/f\.status_code\.in=paid/);
  await closeFilter(page);
  await expect(pills(page).locator('[data-pill="status_code"]')).toContainText(
    /Paid/i,
  );
  await page.goBack();
  await expect(page).not.toHaveURL(/f\.status_code/);
  await expect(
    pills(page).locator('[data-pill="status_code"]'),
  ).not.toContainText(/Paid/i);
});

test.describe("without script", () => {
  test.use({ javaScriptEnabled: false });

  test("journey 5: a storefront link with a filter serves the filtered rows in its HTML", async ({
    page,
  }) => {
    await page.goto("/storefront?f.category.in=kitchen");
    const categories = await page
      .locator("[data-part=paged-items] > li [data-card-field=category]")
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("data-value")),
      );
    expect(categories.length).toBeGreaterThan(0);
    expect(new Set(categories)).toEqual(new Set(["kitchen"]));
  });
});

test.describe("at phone width", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("journey 6: the sidebar closed by hand is still closed at first paint after a reload, and nothing is clipped", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const seen: string[] = [];
      (window as unknown as { sidebarSeen: string[] }).sidebarSeen = seen;
      const frame = () => {
        const sidebar = document.querySelector("[data-part=filter-sidebar]");
        if (sidebar && sidebar.getBoundingClientRect().width > 0) {
          seen.push("sidebar");
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await open(page, "/storefront");
    const sidebar = page.locator("[data-part=filter-sidebar]");
    await page.locator("[data-part=filter-sidebar-trigger]:visible").click();
    await expect(sidebar).toBeVisible();
    await page.locator("[data-sidebar-close]").click();
    await expect(sidebar).toBeHidden();
    await page.reload();
    await expect(page.locator("[data-skeleton]")).toHaveCount(0);
    await page.waitForTimeout(1000);
    await expect(sidebar).toBeHidden();
    expect(
      await page.evaluate(
        () => (window as unknown as { sidebarSeen: string[] }).sidebarSeen,
      ),
    ).toEqual([]);
    await expect(
      page.locator("[data-part=filter-sidebar-trigger]:visible"),
    ).toHaveText("Filters");
    await expectNoSidewaysScroll(page);
  });
});
