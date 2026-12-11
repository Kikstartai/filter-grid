import type { Page } from "@playwright/test";

import {
  apiCount,
  bar,
  countValue,
  expect,
  loaded,
  openGrid,
  pick,
  pills,
  sortButton,
  test,
} from "./fixtures";
import { toRaisedRefusal } from "./grid-oracle";

async function readTotals(page: Page): Promise<number[]> {
  const texts = await page
    .locator('.fg-row .fg-cell[data-field="total"]')
    .allTextContents();
  return texts.map((text) => Number(text.replace(/[^\d.-]/g, "")));
}

function isSortedBy(values: number[], direction: string): boolean {
  return (
    values.length > 1 &&
    values.every(
      (value, index) =>
        index === 0 ||
        (direction === "asc"
          ? value >= values[index - 1]
          : value <= values[index - 1]),
    )
  );
}

async function typeInto(page: Page, selector: string, text: string) {
  await bar(page).locator(selector).click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

test.describe("the one component layer, driven by hand", () => {
  test("journey 1: a search for Ava updates the count, the search box and the URL", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
    const before = await countValue(page).getAttribute("data-count");
    await typeInto(page, "[data-filter=search]", "Ava");
    await expect(page).toHaveURL(/[?&]q=Ava\b/);
    await expect(bar(page).locator("[data-filter=search]")).toHaveValue("Ava");
    const expected = await apiCount("q=Ava");
    await expect(countValue(page)).toHaveAttribute(
      "data-count",
      String(expected),
    );
    expect(String(expected)).not.toBe(before);
  });

  test("journey 2: two statuses show in one pill with a plural count, and Clear all clears them", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await pick(page, "status_code", "paid", "shipped");
    const pill = pills(page).locator('[data-pill-field="status_code"]');
    await expect(pill).toHaveAttribute("data-active", "");
    await expect(pill.locator("[data-pill]")).toHaveText(
      "Status: Paid, Shipped",
    );
    await expect(countValue(page)).toHaveText(/rows/);
    await expect(countValue(page)).not.toHaveText(/^1 row$/);
    await pills(page).locator("[data-pills-clear]").click();
    await expect(page).not.toHaveURL(/f\./);
    await expect(pill).not.toHaveAttribute("data-active");
    await expect(pill.locator("[data-pill]")).toHaveText("Status");
    await expect(pills(page).locator("[data-pills-clear]")).toHaveCount(0);
  });

  test("journey 3: a header sort, then the opposite direction from its menu, reorders the rows and the Sort button", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator('[data-header-sort="total"]').click();
    await expect(page).toHaveURL(/sort=total\.(asc|desc)/);
    const first = new URL(page.url()).searchParams.get("sort") ?? "";
    const direction = first.endsWith("asc") ? "asc" : "desc";
    const opposite = direction === "asc" ? "desc" : "asc";
    await expect(loaded(page)).toBeAttached();
    await expect
      .poll(async () => isSortedBy(await readTotals(page), direction))
      .toBe(true);
    const firstSort = await sortButton(page).textContent();
    await page.locator('[data-header="total"]').hover();
    await page.locator('[data-header-menu="total"]').click();
    await page
      .locator("[data-part=header-menu]")
      .locator(`[data-header-menu-item="sort-${opposite}"]`)
      .click();
    await expect(page).toHaveURL(new RegExp(`sort=total\\.${opposite}`));
    await expect(sortButton(page)).not.toHaveText(firstSort ?? "");
    await expect
      .poll(async () => isSortedBy(await readTotals(page), opposite))
      .toBe(true);
  });

  for (const [code, one] of [
    ["af", "1 ry"],
    ["en", "1 row"],
  ]) {
    test(`journey 5: on /localized/${code} a search for Ship audit log counts ${one}`, async ({
      page,
    }) => {
      await openGrid(page, `/localized/${code}`);
      await typeInto(page, "[data-filter=search]:visible", "Ship audit log");
      await expect(countValue(page)).toHaveText(one);
    });
  }

  test("the export button says it is running while it runs, then shows a refusal beside it", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.waitForLoadState("networkidle");
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/orders/export?**", async (route) => {
      await gate;
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: toRaisedRefusal("export_too_large", { limit: 5 }),
      });
    });
    const button = page.locator("[data-export]:visible");
    await button.click();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button).toContainText("Exporting");
    release();
    await expect(page.locator("[data-export-error]:visible")).toHaveAttribute(
      "role",
      "alert",
    );
    await expect(button).not.toHaveAttribute("aria-busy");
  });

  // A move is the server action moveOrders, so the failure is its POST failing; the codes it maps are held by moves-db.
  test("a row move whose server action fails is put back and said in the status", async ({
    page,
  }) => {
    await openGrid(page, "/orders?sort=rank.asc");
    await page.route("**/orders**", (route) =>
      route.request().method() === "POST" &&
      route.request().headers()["next-action"] !== undefined
        ? route.fulfill({ status: 500, body: "" })
        : route.fallback(),
    );
    const handles = page.locator("[data-reorder-handle]");
    await expect(handles.first()).not.toHaveAttribute("aria-disabled");
    await handles.first().focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await expect(page.locator("[data-reorder-error]")).toBeVisible();
  });
});
