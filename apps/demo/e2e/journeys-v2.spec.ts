import type { Page } from "@playwright/test";

import { bar, expect, openGrid, test, urlPath, watchUrl } from "./fixtures";

const sidebar = (page: Page) => page.locator("[data-part=filter-sidebar]");
const headerMenu = (page: Page, field: string) =>
  page.locator(`[data-header-menu="${field}"]`);
const menuItem = (page: Page, action: string) =>
  page
    .locator("[data-part=header-menu]")
    .locator(`[data-header-menu-item="${action}"]`);

async function listCells(page: Page, field: string): Promise<string[]> {
  return page
    .locator(`.qg-row .qg-cell[data-field="${field}"]`)
    .allTextContents();
}

test.describe("the redesign's journeys on /orders", () => {
  test("journey 1: Status = Paid from the sidebar shows only paid orders, in the URL, with one rows request", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.waitForLoadState("networkidle");
    const watched = await watchUrl(page, "/api/orders");
    await page.locator("[data-part=filter-sidebar-trigger]").click();
    await expect(sidebar(page)).toBeVisible();
    await sidebar(page).locator('[data-filter="status_code"]').click();
    await page.locator('[data-option="paid"]').click();
    await page.keyboard.press("Escape");
    await sidebar(page).locator("[data-slot=drawer-close]").last().click();
    await expect(sidebar(page)).toBeHidden();
    await expect(page).toHaveURL(/f\.status_code\.any_of=paid/);
    await expect
      .poll(async () => [...new Set(await listCells(page, "status_code"))])
      .toEqual(["Paid"]);
    await page.waitForLoadState("networkidle");
    expect(watched.rows).toHaveLength(1);
    expect(watched.rows[0]).toContain("f.status_code.any_of=paid");
  });

  test("journey 2: a header sort and Back each take one rows request, and Back writes nothing", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.waitForLoadState("networkidle");
    const watched = await watchUrl(page, "/api/orders");
    await page.locator('[data-header="total"]').hover();
    await headerMenu(page, "total").click();
    await menuItem(page, "sort-desc").click();
    await expect(page).toHaveURL(/sort=total\.desc/);
    await page.waitForLoadState("networkidle");
    expect(watched.rows).toHaveLength(1);
    const writes = (await watched.changes()).length;
    await page.goBack();
    await expect(page).not.toHaveURL(/sort=/);
    await page.waitForLoadState("networkidle");
    expect(await urlPath(page)).toBe("/orders");
    expect(watched.rows).toHaveLength(2);
    expect(watched.rows[1]).not.toContain("sort=");
    expect((await watched.changes()).length).toBe(writes);
  });

  test("journey 3: a filter on a field the demo's indexes do not name is refused after the request, and the rows stay", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const before = await listCells(page, "order_number");
    expect(before.length).toBeGreaterThan(0);
    const refused = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/orders" &&
        response.status() === 400,
    );
    const note = bar(page).locator('[data-filter="note.value"]');
    await note.fill("gift");
    await note.press("Enter");
    const response = await refused;
    expect(await response.json()).toMatchObject({
      code: "filter_not_indexed",
      params: { field: "note" },
    });
    const alert = page.locator('[data-feed-state="error"]');
    await expect(alert).toHaveText(
      "This grid cannot filter by Note: no index covers it.",
    );
    await expect(alert).toHaveAttribute("role", "alert");
    expect((await listCells(page, "order_number")).slice(0, 10)).toEqual(
      before.slice(0, 10),
    );
    await expect(page).toHaveURL(/f\.note\.contains=gift/);
  });

  test.describe("at 800 px", () => {
    test.use({ viewport: { width: 800, height: 900 } });

    test("a refused query is said once, as one alert, and nothing claims results for it", async ({
      page,
    }) => {
      await openGrid(page, "/orders");
      await page.waitForLoadState("networkidle");
      await expect(page.locator("[data-status=loaded]")).toBeVisible();
      await expect(page.locator("[data-count]")).toBeVisible();
      await expect(page.locator("[data-facet-count]").first()).toBeVisible();
      await expect(page.locator(".qg-facet-note")).toBeVisible();
      const note = bar(page).locator('[data-filter="note.value"]');
      await note.fill("gift");
      await note.press("Enter");
      await expect(page).toHaveURL(/f\.note\.contains=gift/);
      const alert = page.locator("[role=alert]:not(#__next-route-announcer__)");
      await expect(alert).toHaveText(
        "This grid cannot filter by Note: no index covers it.",
      );
      await page.waitForLoadState("networkidle");
      await expect(alert).toHaveCount(1);
      await expect(
        page.getByText("This grid cannot filter by Note", { exact: false }),
      ).toHaveCount(1);
      await expect(page.locator("[data-status=loaded]")).toHaveCount(0);
      await expect(page.locator("[data-status=feed]")).toHaveText("");
      await expect(page.getByText("end of results")).toHaveCount(0);
      await expect(page.locator("[data-part=count]")).toHaveCount(0);
      await expect(page.locator("[data-part=total]")).toHaveCount(0);
      await expect
        .poll(async () => [
          ...new Set(
            await page.locator("[data-facet-count]").allTextContents(),
          ),
        ])
        .toEqual([""]);
      await expect(page.locator(".qg-facet-note")).toHaveCount(0);
      await expect(page.locator("[data-part=grid-rows]")).toHaveAttribute(
        "data-stale",
        "",
      );
      await expect(page.locator(".qg-rows[data-stale]")).toHaveCSS(
        "opacity",
        "0.4",
      );
    });
  });

  test("journey 4: Add filter brings back a parked filter, and its value filters the grid with a chip", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await expect(bar(page).locator('[data-field="item_count"]')).toHaveCount(0);
    await bar(page).locator("[data-part=add-filter-trigger]").click();
    await page.locator('[data-add-filter="item_count"]').click();
    const field = bar(page).locator('[data-field="item_count"]');
    await expect(field).toBeVisible();
    await expect(field).toContainText("Items");
    const min = bar(page).locator('[data-filter="item_count.min"]');
    const max = bar(page).locator('[data-filter="item_count.max"]');
    await min.fill("5");
    await min.press("Enter");
    await max.fill("9");
    await max.press("Enter");
    await expect(page).toHaveURL(/f.item_count.between=5..9/);
    await expect(
      page.locator('[data-chip="filter:item_count:between"]'),
    ).toBeVisible();
    await expect
      .poll(async () =>
        (await listCells(page, "item_count")).every(
          (text) => Number(text) >= 5 && Number(text) <= 9,
        ),
      )
      .toBe(true);
  });

  test("journey 5: the layout switch goes table, list and board, and the URL says so", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-layout=list]").click();
    await expect(page).toHaveURL(/layout=list/);
    await expect(page.locator("[data-card]").first()).toBeVisible();
    await page.locator("[data-layout=board]").click();
    await expect(page).toHaveURL(/layout=board/);
    await expect(page.locator("[data-column]").first()).toBeVisible();
    await page.locator("[data-layout=table]").click();
    await expect(page).not.toHaveURL(/layout=/);
  });
});
