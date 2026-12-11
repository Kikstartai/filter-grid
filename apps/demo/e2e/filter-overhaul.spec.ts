import type { Locator, Page } from "@playwright/test";

import { STOREFRONT_PAGE_SIZE as PAGE } from "../src/core/storefront/storefront-grid-def";

import {
  countValue,
  expect,
  filterPanel,
  openGrid,
  open,
  pills,
  test,
} from "./fixtures";
import { readSentRequest } from "./grid-oracle";
import { cumulativeLayoutShift } from "./theme";

const pill = (page: Page, field: string) =>
  pills(page).locator(`[data-pill="${field}"]`);
const addFilter = (page: Page) =>
  pills(page).locator("[data-part=add-filter-trigger]");
const inPanel = (page: Page, selector: string) =>
  filterPanel(page).locator(selector);

function listInnerBorders(container: Locator): Promise<string[]> {
  return container.evaluate((root) => {
    const outer = root.getBoundingClientRect();
    return [...root.querySelectorAll("*")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const bordered = ["Top", "Right", "Bottom", "Left"].some(
          (side) =>
            style.getPropertyValue(`border-${side.toLowerCase()}-style`) !==
              "none" &&
            parseFloat(
              style.getPropertyValue(`border-${side.toLowerCase()}-width`),
            ) > 0,
        );
        return (
          bordered &&
          box.height > 40 &&
          box.top < outer.bottom &&
          box.bottom > outer.top &&
          element.closest("[popover]") === root.closest("[popover]")
        );
      })
      .map((element) => element.className || element.tagName);
  });
}

function isAssigneeRead(url: string): boolean {
  return (
    new URL(url).pathname === "/api/orders/options" &&
    readSentRequest(url)?.field === "assignee"
  );
}

test("a link with a filter paints the Status pill and the narrowed count with no layout shift", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
  const all = Number(await countValue(page).getAttribute("data-count"));
  await page.goto("/orders?f.status_code.in=shipped");
  await page.evaluate(() => document.fonts.ready);
  await page.reload();
  await expect(pill(page, "status_code")).toHaveText("Status: Shipped");
  await expect
    .poll(async () => Number(await countValue(page).getAttribute("data-count")))
    .toBeLessThan(all);
  await page.waitForLoadState("networkidle");
  expect(await cumulativeLayoutShift(page)).toBe(0);
});

test.describe("the filter overhaul's journeys on /orders", () => {
  test("journey 1: the header reads Orders with its count, no pill shows, and F opens Add filter", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const head = page.locator(".workspace-head");
    await expect(head.getByRole("heading", { name: "Orders" })).toBeVisible();
    await expect(head.locator("[data-count]")).toHaveText(/^[\d\s]+ rows$/);
    await expect(page.locator(".workspace-tools [data-count]")).toHaveCount(0);
    await expect(pills(page).locator("[data-pill]")).toHaveCount(0);
    await expect(addFilter(page)).toBeVisible();
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("f");
    await expect(page.locator("[data-add-filter=status_code]")).toBeVisible();
  });

  test.describe("at 375 px", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("journey 1: the count reads after the title", async ({ page }) => {
      await openGrid(page, "/orders");
      const head = page.locator(".workspace-title");
      const title = await head.locator("h1").boundingBox();
      const count = await head.locator("[data-count]").boundingBox();
      expect(title).not.toBeNull();
      expect(count).not.toBeNull();
      expect(
        count!.y > title!.y + title!.height / 2 || count!.x > title!.x,
      ).toBe(true);
    });
  });

  test("journey 2: Status ticks Shipped and Pending with no operator menu or counts, and Clear removes the filter", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await addFilter(page).click();
    await page.locator("[data-add-filter=status_code]").click();
    await expect(filterPanel(page)).toBeVisible();
    await expect(inPanel(page, '[data-filter="status_code.op"]')).toHaveCount(
      0,
    );
    await expect(inPanel(page, ".fg-choice-count")).toHaveCount(0);
    await expect(
      inPanel(page, '[data-filter="status_code.clear"]'),
    ).toHaveCount(0);
    await inPanel(page, '[data-option="shipped"]').click();
    await inPanel(page, '[data-option="pending"]').click();
    await expect(page).toHaveURL(
      /f\.status_code\.in=shipped&f\.status_code\.in=pending/,
    );
    const filtered = await countValue(page).getAttribute("data-count");
    await expect(countValue(page)).not.toHaveAttribute("data-count", "620000");
    expect(Number(filtered)).toBeGreaterThan(0);
    await inPanel(page, '[data-filter="status_code.clear"]').click();
    await expect(page).not.toHaveURL(/f\.status_code/);
    await expect(countValue(page)).toHaveAttribute("data-count", "620000");
  });

  test("journey 3: Created offers four operators and the custom periods; a financial year survives reload and Back restores the query before it", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await addFilter(page).click();
    await page.locator("[data-add-filter=created_at]").click();
    await inPanel(page, '[data-filter="created_at.op"]').click();
    const ops = page.locator("[data-part=op-menu] [data-option]");
    await expect(ops).toHaveText([
      /in period/,
      /between/,
      /on or after/,
      /on or before/,
    ]);
    await page.keyboard.press("Escape");
    const periods = inPanel(page, '[data-filter="created_at.period"]');
    await expect(periods.locator("[data-option]")).toHaveText([
      "Today",
      "Last 7 days",
      "Last 30 days",
      "This month",
      "Last month",
      "This financial year",
      "Last financial year",
      "Spring sale 2026",
    ]);
    await periods.locator('[data-option="last-financial-year"]').click();
    await expect(page).toHaveURL(
      /f\.created_at\.in_period=last-financial-year/,
    );
    await page.keyboard.press("Escape");
    await expect(pill(page, "created_at")).toContainText("Last financial year");
    await page.reload();
    await expect(pill(page, "created_at")).toContainText("Last financial year");
    await page.goBack();
    await expect(page).not.toHaveURL(/in_period/);
  });

  test("journey 4: Assignee loads its names on open and as you type, one request each, and a pick narrows the rows", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const reads: string[] = [];
    page.on("request", (request) => {
      if (isAssigneeRead(request.url())) {
        reads.push(request.url());
      }
    });
    await addFilter(page).click();
    await page.locator("[data-add-filter=assignee]").click();
    expect(reads).toEqual([]);
    const input = inPanel(page, '[data-filter="assignee"]');
    await input.click();
    const options = page.locator('[role="option"]');
    await expect(options.filter({ hasText: "Priya Naidoo" })).toBeVisible();
    expect(reads).toHaveLength(1);
    await input.pressSequentially("Pri");
    await expect(options.filter({ hasText: "Glen Kitchen" })).toHaveCount(0);
    await expect(options.filter({ hasText: "Priya Naidoo" })).toBeVisible();
    expect(reads).toHaveLength(2);
    await options.filter({ hasText: "Priya Naidoo" }).click();
    await expect(page).toHaveURL(/f\.assignee\.in=priya/);
    await expect(countValue(page)).not.toHaveAttribute("data-count", "620000");
    await page.keyboard.press("Escape");
    await expect(pill(page, "assignee")).toContainText("Priya Naidoo");
  });

  test("journey 5: a column menu's first item reads Filter and opens a popover whose list has one border", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator('[data-header-menu="status_code"]').click();
    const first = page
      .locator("[data-part=header-menu] [data-header-menu-item]")
      .first();
    await expect(first).toHaveText("Filter");
    await first.click();
    const popover = page.locator(".fg-popover-filter");
    await expect(popover.locator(".fg-choice-list")).toBeVisible();
    expect(await listInnerBorders(popover)).toEqual([]);
    await page.keyboard.press("Escape");
    await page.locator('[data-header-menu="created_at"]').click();
    await page
      .locator('[data-part=header-menu] [data-header-menu-item="filter"]')
      .click();
    await expect(popover.locator(".fg-periods")).toBeVisible();
    expect(await listInnerBorders(popover)).toEqual([]);
  });

  test("no filter popover draws a bordered list inside its own border: choice, period or lookup", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    for (const field of ["status_code", "created_at", "assignee"]) {
      await addFilter(page).click();
      await page.locator(`[data-add-filter=${field}]`).click();
      await expect(filterPanel(page)).toBeVisible();
      if (field === "assignee") {
        await inPanel(page, '[data-filter="assignee"]').click();
        await expect(page.locator('[role="option"]').first()).toBeVisible();
      }
      expect({
        field,
        boxes: await listInnerBorders(page.locator(".fg-popover-filter")),
      }).toEqual({ field, boxes: [] });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(filterPanel(page)).toHaveCount(0);
    }
  });
});

test("journey 6: /storefront has no facet strip, reaches categories through Add filter, and Load more still works", async ({
  page,
}) => {
  await open(page, "/storefront");
  await expect(page.locator("[class*=facet], [data-part*=facet]")).toHaveCount(
    0,
  );
  await page.locator("[data-part=sidebar-add]").first().click();
  await page.locator("[data-add-filter=category]").click();
  await expect(page.locator('[data-filter="category"]').first()).toBeVisible();
  const items = page.locator("[data-part=paged-items] > li");
  await expect(items).toHaveCount(PAGE);
  await page.getByRole("link", { name: "Load more" }).click();
  await expect(items).toHaveCount(2 * PAGE);
});

test("the storefront sidebar's Category list draws no border inside its section", async ({
  page,
}) => {
  await open(page, "/storefront");
  await page.locator("[data-part=sidebar-add]:visible").click();
  await page.locator("[data-add-filter=category]").click();
  const section = page.locator(
    "[data-part=filter-sidebar] [data-section=category]",
  );
  await expect(section.locator(".fg-choice-list")).toBeVisible();
  expect(await listInnerBorders(section)).toEqual([]);
});

test.describe("at phone width", () => {
  test.use({ viewport: { width: 375, height: 760 } });

  test("the storefront drawer's Category list draws no border inside its section", async ({
    page,
  }) => {
    await open(page, "/storefront");
    await page.locator("[data-part=filter-sidebar-trigger]:visible").click();
    await page.locator("[data-part=sidebar-add]:visible").click();
    await page.locator("[data-add-filter=category]").click();
    const section = page.locator(
      "[data-part=filter-sidebar] [data-section=category]",
    );
    await expect(section.locator(".fg-choice-list")).toBeVisible();
    expect(await listInnerBorders(section)).toEqual([]);
  });
});
