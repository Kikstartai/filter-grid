import type { Page } from "@playwright/test";

import {
  expect,
  filterPanel,
  openFilter,
  openGrid,
  pills,
  ORDERS_ROWS_PATH,
  timeOutFilter,
  test,
  urlPath,
  watchUrl,
} from "./fixtures";

const pill = (page: Page, field: string) =>
  pills(page).locator(`[data-pill="${field}"]`);
const headerMenu = (page: Page, field: string) =>
  page.locator(`[data-header-menu="${field}"]`);
const menuItem = (page: Page, action: string) =>
  page
    .locator("[data-part=header-menu]")
    .locator(`[data-header-menu-item="${action}"]`);

async function listCells(page: Page, field: string): Promise<string[]> {
  return page
    .locator(`.fg-row .fg-cell[data-field="${field}"]`)
    .allTextContents();
}

test.describe("the redesign's journeys on /orders", () => {
  test("journey 1: Status = Paid from its pill shows only paid orders, in the URL, with one rows request", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.waitForLoadState("networkidle");
    const watched = await watchUrl(page, ORDERS_ROWS_PATH);
    await openFilter(page, "status_code");
    await filterPanel(page).locator('[data-option="paid"]').click();
    await page.keyboard.press("Escape");
    await expect(filterPanel(page)).toHaveCount(0);
    await expect(pill(page, "status_code")).toHaveText("Status: Paid");
    await expect(page).toHaveURL(/f\.status_code\.in=paid/);
    await expect
      .poll(async () => [...new Set(await listCells(page, "status_code"))])
      .toEqual(["Paid"]);
    await page.waitForLoadState("networkidle");
    expect(watched.rows).toHaveLength(1);
    expect(watched.rows[0].filters).toContainEqual({
      field: "status_code",
      op: "in",
      values: ["paid"],
    });
  });

  test("journey 2: a header sort and Back each take one rows request, and Back writes nothing", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.waitForLoadState("networkidle");
    const watched = await watchUrl(page, ORDERS_ROWS_PATH);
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
    expect(watched.rows[1].sort).not.toContainEqual({
      field: "total",
      direction: "desc",
    });
    expect((await watched.changes()).length).toBe(writes);
  });

  test("journey 3: a filter the application refuses is said after the request, and the rows stay", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const before = await listCells(page, "order_number");
    expect(before.length).toBeGreaterThan(0);
    await timeOutFilter(page, "note");
    const panel = await openFilter(page, "note");
    const note = panel.locator('[data-filter="note.value"]');
    await note.fill("gift");
    await note.press("Enter");
    const alert = page.locator('[data-feed-state="error"]');
    await expect(alert).toHaveText(
      "The query took too long. Narrow the filters and try again.",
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
      await timeOutFilter(page, "note");
      await expect(page.locator("[data-status=loaded]")).toBeAttached();
      await expect(page.locator("[data-count]")).toBeVisible();
      const panel = await openFilter(page, "note");
      const note = panel.locator('[data-filter="note.value"]');
      await note.fill("gift");
      await note.press("Enter");
      await expect(page).toHaveURL(/f\.note\.contains=gift/);
      const alert = page.locator("[role=alert]:not(#__next-route-announcer__)");
      await expect(alert).toHaveText(
        "The query took too long. Narrow the filters and try again.",
      );
      await page.waitForLoadState("networkidle");
      await expect(alert).toHaveCount(1);
      await expect(
        page.getByText("The query took too long", { exact: false }),
      ).toHaveCount(1);
      await expect(page.locator("[data-status=loaded]")).toHaveCount(0);
      await expect(page.locator("[data-status=feed]")).toHaveText("");
      await expect(page.getByText("end of results")).toHaveCount(0);
      await expect(page.locator("[data-part=count]")).toHaveCount(0);
      await expect(page.locator("[data-part=total]")).toHaveCount(0);
      await expect(page.locator("[data-part=grid-rows]")).toHaveAttribute(
        "data-stale",
        "",
      );
      await expect(page.locator(".fg-rows[data-stale]")).toHaveCSS(
        "opacity",
        "0.4",
      );
    });
  });

  test("journey 4: Add filter brings back a hidden filter, and its value filters the grid with an active pill", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await expect(pill(page, "total")).toHaveCount(0);
    await pills(page).locator("[data-part=add-filter-trigger]").click();
    await page.locator('[data-add-filter="total"]').click();
    const field = filterPanel(page).locator('[data-field="total"]');
    await expect(field).toBeVisible();
    await expect(pill(page, "total")).toContainText("Total");
    const min = field.locator('[data-filter="total.min"]');
    const max = field.locator('[data-filter="total.max"]');
    await min.fill("100");
    await min.press("Enter");
    await max.fill("900");
    await max.press("Enter");
    await expect(page).toHaveURL(/f\.total\.between=10000\.\.90000/);
    await expect(
      pills(page).locator('[data-pill-field="total"][data-active]'),
    ).toBeVisible();
    await expect(pill(page, "total")).toHaveText(
      /^Total: R\s100,00 – R\s900,00$/,
    );
    await expect
      .poll(async () =>
        (await listCells(page, "total")).every((text) => {
          const cents = Number(text.replace(/\D/g, ""));
          return cents >= 10000 && cents <= 90000;
        }),
      )
      .toBe(true);
  });

  test("journey 5: the view type switch goes table, cards and board, and the URL says so", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-view-type=cards]").click();
    await expect(page).toHaveURL(/view-type=cards/);
    await expect(page.locator("[data-card]").first()).toBeVisible();
    await page.locator("[data-view-type=board]").click();
    await expect(page).toHaveURL(/view-type=board/);
    await expect(page.locator("[data-column]").first()).toBeVisible();
    await page.locator("[data-view-type=table]").click();
    await expect(page).not.toHaveURL(/view-type=/);
  });
});
