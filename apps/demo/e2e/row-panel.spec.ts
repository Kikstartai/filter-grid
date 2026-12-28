import type { Page } from "@playwright/test";

import { expect, openGrid, pick, test } from "./fixtures";

const panel = (page: Page) => page.locator("[data-part=row-panel]");
const button = (page: Page, name: string) =>
  page.locator(`[data-row-panel="${name}"]`);
const orderCell = (page: Page, row: number) =>
  page.locator(`[data-row="${row}"] [data-field="order_number"]`);
const MISSING_KEY = "00000000-0000-0000-0000-000000000000";

async function orderNumber(page: Page, row: number): Promise<string> {
  return ((await orderCell(page, row).textContent()) ?? "").trim();
}

async function openFirstRow(page: Page): Promise<string> {
  const order = await orderNumber(page, 0);
  await page.locator("[data-row-open]").first().click();
  await expect(panel(page)).toHaveAttribute("aria-label", order);
  return order;
}

function key(page: Page): string {
  return new URL(page.url()).searchParams.get("row") ?? "";
}

async function panelWidth(page: Page): Promise<number> {
  return (await panel(page).boundingBox())?.width ?? 0;
}

function isFocusInGrid(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.activeElement?.closest(".fg-row") !== null &&
      document.activeElement?.closest(".fg-row-panel") === null,
  );
}

test.describe("the row panel on /orders", () => {
  test("journey 1: a row's title opens the panel with its sections, marks the row and puts its key in the URL", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await openFirstRow(page);
    await expect(page).toHaveURL(/[?&]row=[0-9a-f-]{36}/);
    await expect(page.locator("[data-open-row]")).toHaveCount(1);
    expect(Math.round(await panelWidth(page))).toBe(420);
    await expect(panel(page).locator("[data-panel-field]")).toHaveCount(10);
    await expect(panel(page).locator("[data-order-summary]")).toBeVisible();
    await expect(
      panel(page).locator("[data-order-summary] .demo-card-primary"),
    ).not.toBeEmpty();
    await expect(page.locator("[data-customer-orders]")).toBeVisible();
  });

  test("journey 2: Down three times shows each row in turn while focus stays in the grid", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await openFirstRow(page);
    await page.locator('[data-row="0"] [data-field="customer_name"]').click();
    for (const row of [1, 2, 3]) {
      await page.keyboard.press("ArrowDown");
      await expect(panel(page)).toHaveAttribute(
        "aria-label",
        await orderNumber(page, row),
      );
      expect(await isFocusInGrid(page)).toBe(true);
    }
  });

  test("journey 3: Expand widens the panel and survives a reload on the same row", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const order = await openFirstRow(page);
    const narrow = await panelWidth(page);
    await button(page, "expand").click();
    await expect(button(page, "collapse")).toBeVisible();
    await expect.poll(() => panelWidth(page)).toBeGreaterThan(narrow + 200);
    await page.reload();
    await expect(panel(page)).toHaveAttribute("aria-label", order);
    await expect(button(page, "collapse")).toBeVisible();
    await expect.poll(() => panelWidth(page)).toBeGreaterThan(narrow + 200);
  });

  test("journey 4: the handle resizes the panel by drag and by keys, within its limits, and the columns stay aligned", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await openFirstRow(page);
    const start = await panelWidth(page);
    const handle = page.locator("[data-part=row-panel-handle]");
    const box = await handle.boundingBox();
    if (!box) {
      throw new Error("the handle has no box");
    }
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x - 100, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => panelWidth(page)).toBeGreaterThan(start + 60);
    const dragged = await panelWidth(page);
    await handle.focus();
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => panelWidth(page)).toBeGreaterThan(dragged);
    const after = await handle.boundingBox();
    await page.mouse.move((after?.x ?? 0) + 2, y);
    await page.mouse.down();
    await page.mouse.move(1490, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => panelWidth(page)).toBeGreaterThanOrEqual(319);
    expect(await panelWidth(page)).toBeLessThan(start);
    const header = await page
      .locator('[role=columnheader]:has([data-header-sort="total"])')
      .boundingBox();
    const cell = await page
      .locator('[data-row="0"] [data-field="total"]')
      .boundingBox();
    expect(Math.round(cell?.x ?? 0)).toBe(Math.round(header?.x ?? -1));
  });

  test("journey 5: F6 then Escape closes the panel onto the row's cell, and Back closes it too", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const order = await openFirstRow(page);
    await page.locator('[data-row="0"] [data-field="customer_name"]').click();
    await page.keyboard.press("F6");
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]row=/);
    const focused = await page.evaluate(
      () =>
        document.activeElement
          ?.closest(".fg-row")
          ?.querySelector('[data-field="order_number"]')
          ?.textContent?.trim() ?? null,
    );
    expect(focused).toBe(order);
    await openFirstRow(page);
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
  });

  test("journey 6: a filter that removes the open row keeps it and says it is not in these results", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const order = await openFirstRow(page);
    const status = await page
      .locator('[data-row="0"] [data-field="status_code"]')
      .getAttribute("data-value");
    const other = status === "failed" ? "refunded" : "failed";
    const opened = key(page);
    await page.locator('[data-row="0"] [data-field="customer_name"]').click();
    await pick(page, "status_code", other);
    await expect(orderCell(page, 0)).not.toHaveText(order);
    await expect(panel(page)).toHaveAttribute("aria-label", order);
    await expect(page).toHaveURL(new RegExp(`row=${opened}`));
    await expect(
      panel(page).locator('[data-row-panel-state="not-matching"]'),
    ).toBeVisible();
  });

  test("journey 7: a row key far past the first page shows that row", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const order = await openFirstRow(page);
    const key = new URL(page.url()).searchParams.get("row");
    await openGrid(page, `/orders?sort=created_at.asc&row=${key}`);
    await expect(panel(page)).toHaveAttribute("aria-label", order);
    await expect(page).toHaveURL(new RegExp(`row=${key}`));
    await expect(page.locator("[data-open-row]")).toHaveCount(0);
  });

  test("journey 8: a row key no row holds says the row wasn't found", async ({
    page,
  }) => {
    await openGrid(page, `/orders?row=${MISSING_KEY}`);
    await expect(panel(page)).toHaveAttribute(
      "data-row-panel-status",
      "missing",
    );
    await expect(
      panel(page).locator('[data-row-panel-state="missing"]'),
    ).toBeVisible();
  });

  test("journey 9: at phone width the panel covers the grid and Close returns to the same row", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openGrid(page, "/orders?view-type=table");
    const order = await openFirstRow(page);
    await expect(panel(page)).toHaveAttribute("data-cover", "");
    expect(
      await panel(page)
        .locator("[data-panel-field] dt")
        .first()
        .evaluate((field) => {
          const box = field.getBoundingClientRect();
          const top = document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          );
          return top?.closest("[data-part=row-panel]") !== null;
        }),
    ).toBe(true);
    await button(page, "close").click();
    await expect(panel(page)).toHaveCount(0);
    await expect(orderCell(page, 0)).toHaveText(order);
    await expect(orderCell(page, 0)).toBeInViewport();
  });

  for (const part of ["list", "cards"]) {
    test(`in the ${part}, Escape from the panel gives focus back to the open row`, async ({
      page,
    }) => {
      await openGrid(page, `/orders?view-type=${part}`);
      await page.locator("[data-row-open]").first().click();
      await expect(panel(page)).toBeVisible();
      await page.keyboard.press("F6");
      await expect(panel(page)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(panel(page)).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.activeElement?.closest("[data-card]") !== null,
        ),
      ).toBe(true);
    });
  }
});

test("a grid without a panel leaves a row key in the URL alone", async ({
  page,
}) => {
  await openGrid(page, "/memory?row=3");
  await page.locator('[data-row="0"] [data-col]').nth(1).click();
  await page.keyboard.press("ArrowDown");
  await expect(page).toHaveURL(/[?&]row=3(&|$)/);
  await expect(page.locator("[data-open-row]")).toHaveCount(0);
  await expect(page.locator("[data-status=active]")).toHaveAttribute(
    "data-value",
    /^1:/,
  );
});
