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

async function exactCount(page: Page, query: string): Promise<number> {
  const response = await page.request.get(`/api/orders/count?${query}&exact=1`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { count: number }).count;
}

test.describe("orders, with every operation running live", () => {
  test("journey 1: a filter loads its rows, the count reads 10,000+, and Exact count turns it exact", async ({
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
    await expect(exact).toBeEnabled();
    const rows = await exactCount(page, "f.status_code.any_of=paid");
    await exact.click();
    await expect(countValue(page)).toHaveAttribute(
      "data-count-source",
      "exact",
    );
    await expect(countValue(page)).toHaveAttribute("data-count", String(rows));
    await expect(total(page)).toHaveAttribute("data-total", "live");
  });

  test("journey 2: not equals is an option like any other, and its filter runs on the server", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await bar(page).locator('[data-filter="total.op"]').click();
    const option = page.locator('[data-option="not_equals"]:visible');
    await expect(option).not.toHaveAttribute("data-disabled", "");
    await expect(option.locator("[data-option-reason]")).toHaveCount(0);
    await option.click();
    await expect(bar(page).locator('[data-filter="total.op"]')).toHaveText(
      /not equals/,
    );
    const value = bar(page).locator('[data-filter="total.value"]');
    await value.fill("1000");
    await value.press("Enter");
    await expect(page).toHaveURL(/f\.total\.not_equals=100000/);
    await expect(
      page.locator('[data-chip="filter:total:not_equals"]'),
    ).toBeVisible();
    await expect(countValue(page)).toHaveText(/^10.000\+ rows$/);
    await expect(page.locator("[data-feed-state=error]")).toHaveCount(0);
  });

  test("journey 3: Match any and the search are reached by Tab and take the keyboard", async ({
    page,
  }) => {
    await openGrid(
      page,
      "/orders?f.status_code.any_of=failed&f.channel.any_of=phone",
    );
    await page.locator("[data-count]").click();
    const searchBox = bar(page).locator("[data-filter=search]");
    await tabTo(page, searchBox);
    await expect(searchBox).not.toHaveAttribute("aria-disabled", "true");
    await page.keyboard.type("mokoena");
    await expect(searchBox).toHaveValue("mokoena");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/q=mokoena/);
    await page.locator("[data-count]").click();
    const matchAll = bar(page).locator('[data-combine="and"]');
    await tabTo(page, matchAll);
    await expect(
      bar(page).locator('[data-filter="combine"]'),
    ).not.toHaveAttribute("aria-description", /.+/);
    await expect(bar(page).locator('[data-combine="or"]')).toBeEnabled();
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(/match=any/);
    await expect(page.locator("[data-feed-state=error]")).toHaveCount(0);
  });

  test("journey 4: a typed URL with not equals runs, and one the route refuses shows its message with the chip kept", async ({
    page,
  }) => {
    const answered = await page.request.get(
      "/api/orders?f.total.not_equals=100000&limit=5",
    );
    expect(answered.status()).toBe(200);
    await openGrid(page, "/orders?f.total.not_equals=100000");
    await expect(
      page.locator('[data-chip="filter:total:not_equals"]'),
    ).toBeVisible();
    await expect(countValue(page)).toHaveText(/^10.000\+ rows$/);
    await expect(page.getByText("Application error")).toHaveCount(0);

    const refused = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/orders" &&
        response.status() === 400,
    );
    await page.goto("/orders?f.note.contains=gift");
    expect(await (await refused).json()).toMatchObject({
      code: "filter_not_indexed",
      params: { field: "note" },
    });
    await expect(page.locator("[data-feed-state=error]")).toHaveText(
      "This grid cannot filter by Note: no index covers it.",
    );
    await expect(
      page.locator('[data-chip="filter:note:contains"]'),
    ).toBeVisible();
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
