import type { Locator, Page } from "@playwright/test";

import {
  bar,
  countValue,
  expect,
  loaded,
  openGrid,
  pick,
  test,
  total,
} from "./fixtures";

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

test.describe("orders, with every operation not allowed", () => {
  test("journey 1: an indexed filter loads rows in index order and the count reads 10,000+", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await pick(page, "status_code", "paid");
    await expect(countValue(page)).toHaveAttribute(
      "data-count-source",
      "capped",
    );
    await expect(countValue(page)).toHaveText(/^10.000\+ rows$/);
    await expect(loaded(page)).toBeVisible();
    const statuses = await page
      .locator(".qg-cell[data-field=status_code]")
      .allTextContents();
    expect(statuses.length).toBeGreaterThan(5);
    expect(new Set(statuses.map((text) => text.trim()))).toEqual(
      new Set(["Paid"]),
    );
    const exact = page.locator("[data-count-exact]");
    await expect(exact).toHaveAttribute("aria-disabled", "true");
    await expect(exact).toHaveAttribute(
      "aria-description",
      "No index answers an exact count on this grid.",
    );
  });

  test("journey 2: not equals is a disabled option whose reason says no index answers it", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await bar(page).locator('[data-filter="total.op"]').click();
    const option = page.locator('[data-option="not_equals"]');
    await expect(option).toHaveAttribute("data-disabled", "");
    await expect(option.locator("[data-option-reason]")).toHaveText(
      "No index answers “not equals” on Total.",
    );
    await option.click({ force: true });
    await expect(bar(page).locator('[data-filter="total.op"]')).not.toHaveText(
      /not equals/,
    );
    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/not_equals/);
  });

  test("journey 3: Match any and the search are disabled and read their reasons when Tab reaches them", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-count]").click();
    const searchBox = bar(page).locator("[data-filter=search]");
    await tabTo(page, searchBox);
    await expect(searchBox).toHaveAttribute("aria-disabled", "true");
    await expect(searchBox).toHaveAttribute(
      "aria-description",
      "No index answers the search on this grid.",
    );
    await page.keyboard.type("acme");
    await expect(searchBox).toHaveValue("");
    await page.locator("[data-count]").click();
    const matchAll = bar(page).locator('[data-combine="and"]');
    await tabTo(page, matchAll);
    await expect(bar(page).locator('[data-filter="combine"]')).toHaveAttribute(
      "aria-description",
      "No index answers Match any on this grid.",
    );
    await expect(bar(page).locator('[data-combine="or"]')).toBeDisabled();
  });

  test("journey 4: a typed URL with not equals is refused by the server and the grid falls back to the default query", async ({
    page,
  }) => {
    const refused = await page.request.get(
      "/api/orders?f.total.not_equals=100000",
    );
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: "filter_unindexed",
      params: { field: "total", op: "not_equals" },
    });
    await openGrid(page, "/orders?f.total.not_equals=100000");
    await expect(page.locator('[data-chip^="filter:"]')).toHaveCount(0);
    await expect(countValue(page)).toHaveText(/^10.000\+ rows$/);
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
    await bar(page).locator('[data-combine="or"]').click();
    await expect(page).toHaveURL(/match=any/);
    await bar(page).locator("[data-filter=group]").click();
    await page.locator('[data-option="status"]').click();
    await expect(page).toHaveURL(/group=status/);
    await expect(countValue(page)).toHaveAttribute(
      "data-count-source",
      "exact",
    );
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
