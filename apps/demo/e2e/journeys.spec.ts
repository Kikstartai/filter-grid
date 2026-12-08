import type { Locator, Page } from "@playwright/test";

import {
  apiCount,
  apiRows,
  timeOutFilter,
  bar,
  countValue,
  expect,
  expectCount,
  groupButton,
  loaded,
  openFilter,
  openGrid,
  pick,
  pills,
  test,
  total,
} from "./fixtures";

const pill = (page: Page, field: string) =>
  pills(page).locator(`[data-pill="${field}"]`);
const activePill = (page: Page, field: string) =>
  pills(page).locator(`[data-pill-field="${field}"][data-active]`);

async function tabTo(page: Page, target: Locator, limit = 60): Promise<void> {
  for (let step = 0; step < limit; step++) {
    await page.keyboard.press("Tab");
    if (
      await target.evaluate((element) => element === document.activeElement)
    ) {
      return;
    }
  }
  throw new Error("the control was never reached by Tab");
}

test.describe("orders, with every operation running live", () => {
  test("journey 1: a filter loads its rows and the count reads the server's exact count", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await pick(page, "status_code", "paid");
    const rows = await apiCount("f.status_code.in=paid");
    await expectCount(page, rows);
    await expect(loaded(page)).toBeAttached();
    const statuses = await page
      .locator(".qg-cell[data-field=status_code]")
      .allTextContents();
    expect(statuses.length).toBeGreaterThan(5);
    expect(new Set(statuses.map((text) => text.trim()))).toEqual(
      new Set(["Paid"]),
    );
    await expect(total(page)).toHaveAttribute("data-total", "live");
  });

  test("journey 2: not equals is an option like any other, and its filter runs on the server", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const panel = await openFilter(page, "total");
    await panel.locator('[data-filter="total.op"]').click();
    const option = page.locator('[data-part=op-menu] [data-option="neq"]');
    await expect(option).not.toHaveAttribute("data-disabled", "");
    await expect(option.locator("[data-option-reason]")).toHaveCount(0);
    await option.click();
    await expect(panel.locator('[data-filter="total.op"]')).toHaveText(
      /not equals/,
    );
    const value = panel.locator('[data-filter="total.value"]');
    await value.fill("1000");
    await value.press("Enter");
    await expect(page).toHaveURL(/f\.total\.neq=100000/);
    await expect(activePill(page, "total")).toBeVisible();
    await expect(pill(page, "total")).toHaveText(/^Total: not equals /);
    await expectCount(page, await apiCount("f.total.neq=100000"));
    await expect(page.locator("[data-feed-state=error]")).toHaveCount(0);
  });

  test("journey 3: Match any and the search are reached by Tab and take the keyboard", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.status_code.in=failed&f.channel.in=phone");
    await page.locator("[data-count]").click();
    const searchBox = bar(page).locator("[data-filter=search]");
    await tabTo(page, searchBox);
    await expect(searchBox).not.toHaveAttribute("aria-disabled", "true");
    await page.keyboard.type("mokoena");
    await expect(searchBox).toHaveValue("mokoena");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/q=mokoena/);
    await page.locator("[data-count]").click();
    const matchAll = pills(page).locator('[data-combine="and"]');
    await tabTo(page, matchAll);
    await expect(
      pills(page).locator('[data-filter="combine"]'),
    ).not.toHaveAttribute("aria-description", /.+/);
    await expect(pills(page).locator('[data-combine="or"]')).toBeEnabled();
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(/match=any/);
    await expect(page.locator("[data-feed-state=error]")).toHaveCount(0);
  });

  test("journey 4: a typed URL with not equals runs, and one the application refuses shows its message with the pill kept", async ({
    page,
  }) => {
    expect(await apiRows("f.total.neq=100000&limit=5")).toHaveLength(5);
    await openGrid(page, "/orders?f.total.neq=100000");
    await expect(activePill(page, "total")).toBeVisible();
    await expect(pill(page, "total")).toHaveText(/^Total: not equals /);
    await expectCount(page, await apiCount("f.total.neq=100000"));
    await expect(page.getByText("Application error")).toHaveCount(0);

    await timeOutFilter(page, "note");
    await page.goto("/orders?f.note.contains=gift");
    await expect(page.locator("[data-feed-state=error]")).toHaveText(
      "The query took too long. Narrow the filters and try again.",
    );
    await expect(activePill(page, "note")).toBeVisible();
    await expect(pill(page, "note")).toHaveText("Note: contains “gift”");
    await expect(page).toHaveURL(/f\.note\.contains=gift/);
    await expect(page.getByText("Application error")).toHaveCount(0);
  });
});

test.describe("tasks, with every operation allowed", () => {
  test("journey 5: two filters under Match any, grouped by status, show an exact count, live totals and group counts", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    await pick(page, "team", "growth");
    await pick(page, "priority", "high");
    await pills(page).locator('[data-combine="or"]').click();
    await expect(page).toHaveURL(/match=any/);
    await groupButton(page).click();
    await page.locator('[data-group-entry="status"]').click();
    await expect(page).toHaveURL(/group=status/);
    await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
    const counted = Number(await countValue(page).getAttribute("data-count"));
    expect(counted).toBeGreaterThan(0);
    await expect(total(page).first()).toHaveAttribute("data-total", "live");
    const groupCounts = page.locator("[data-group-count]");
    await expect(groupCounts.first()).toBeVisible();
    const sum = (await groupCounts.allTextContents())
      .map((text) => Number(text.replace(/\D/g, "")))
      .reduce((a, b) => a + b, 0);
    expect(sum).toBe(counted);
  });
});
