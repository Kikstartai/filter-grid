import type { Page } from "@playwright/test";

import {
  apiCount,
  attrs,
  bar,
  closeFilter,
  countValue,
  dragBy,
  expect,
  expectCount,
  expectWidth,
  loaded,
  open,
  openFilter,
  openGrid,
  pick,
  pills,
  search,
  sortButton,
  test,
  texts,
  total,
  urlPath,
} from "./fixtures";

const PART_ROOTS: Record<string, string> = {
  "filter-bar": "filter-bar",
  pills: "filter-pills",
  sidebar: "filter-sidebar-trigger",
  count: "count",
  total: "total",
  grid: "grid",
  list: "list",
  cards: "cards",
  board: "board",
};

const activePill = (page: Page, field: string) =>
  pills(page).locator(`[data-pill-field="${field}"][data-active]`);

function countApiRequests(page: Page): () => number {
  let requests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) {
      requests++;
    }
  });
  return () => requests;
}

test("the in-memory route filters, sorts and totals with no request", async ({
  page,
}) => {
  const requests = countApiRequests(page);
  await openGrid(page, "/memory");
  await expect(countValue(page)).toHaveAttribute("data-count", "400");
  await expect(bar(page).locator("[data-unavailable]")).toHaveCount(0);
  await pick(page, "team", "growth");
  await pick(page, "priority", "high");
  await expect(countValue(page)).toHaveAttribute("data-count", "41");
  await search(page, "fix");
  await page.locator('[data-header-sort="budget"]').click();
  await expect(page).toHaveURL(/sort=budget/);
  await expect(countValue(page)).toHaveAttribute("data-count", "5");
  await expect(total(page).locator("[data-total-sum]").first()).toHaveText(
    "$4,640.00",
  );
  await expect(bar(page).locator("[data-unavailable]")).toHaveCount(0);
  await pick(page, "team", "platform");
  await expect(countValue(page)).toHaveAttribute("data-count", "11");
  await expect(pills(page).locator('[data-pill="team"]')).toHaveText(
    "Team: Growth, Platform",
  );
  await page.locator("[data-view-type=board]").click();
  await expect(page.locator("[data-column]").first()).toBeVisible();
  const lanes = await attrs(page.locator("[data-column]"), "data-loaded");
  expect(lanes.reduce((sum, n) => sum + Number(n), 0)).toBe(11);
  expect(requests()).toBe(0);
});

test("the list keeps the query, and /restyled draws it too", async ({
  page,
}) => {
  for (const path of ["/orders", "/restyled"]) {
    await open(page, `${path}?view-type=list&f.region.in=gauteng`);
    await expect(
      page.locator("[data-part=list] [data-card]").first(),
    ).toBeVisible();
    await expect(activePill(page, "region")).toBeVisible();
  }
});

test.describe("parts mount alone", () => {
  for (const [part, root] of Object.entries(PART_ROOTS)) {
    test(part, async ({ page }) => {
      await open(page, `/parts/${part}?f.status_code.in=refunded`);
      const solo = page.locator(`[data-solo-part="${part}"]`);
      await expect(solo.locator(`[data-part="${root}"]`).first()).toBeVisible();
      await expect(solo.locator("[data-part=query-readout]")).toContainText(
        '"refunded"',
      );
      const others = Object.values(PART_ROOTS).filter(
        (other) => other !== root,
      );
      const present = new Set(
        await attrs(solo.locator("[data-part]"), "data-part"),
      );
      expect(others.filter((other) => present.has(other))).toEqual([]);
    });
  }
});

test("table, cards and board keep the query", async ({ page }) => {
  await openGrid(page, "/orders");
  await pick(page, "region", "gauteng");
  await page.locator("[data-view-type=cards]").click();
  await expect(page).toHaveURL(
    /f\.region\.in=gauteng.*view-type=cards|view-type=cards.*f\.region\.in=gauteng/,
  );
  await expect(activePill(page, "region")).toBeVisible();
  await expect(page.locator("[data-card]").first()).toBeVisible();
  await page.locator("[data-view-type=board]").click();
  await expect(page).toHaveURL(/view-type=board/);
  await expect(page.locator("[data-column]")).toHaveCount(7);
  await expect(page.locator("[data-column] [data-card]").first()).toBeVisible();
  await expect
    .poll(async () =>
      (await texts(page.locator("[data-column-count]"))).every((text) =>
        /^\d[\d\s]*\+?$/.test(text),
      ),
    )
    .toBe(true);
  await expect(activePill(page, "region")).toBeVisible();
  await page.locator("[data-view-type=table]").click();
  await expect(page).not.toHaveURL(/view-type=/);
  await expect(page).toHaveURL(/f\.region\.in=gauteng/);
  await expect(activePill(page, "region")).toBeVisible();
});

test("URL round-trip", async ({ page }) => {
  await open(
    page,
    "/orders?f.status_code.in=shipped&f.region.in=gauteng&sort=created_at.asc&view-type=cards",
  );
  await expect(page.locator("[data-part=cards]")).toBeVisible();
  await expect(
    pills(page).locator("[data-pill-field][data-active]"),
  ).toHaveCount(2);
  await expect(sortButton(page)).toHaveText(/Sort: Created, oldest first/);
  expect(await urlPath(page)).toBe(
    "/orders?f.status_code.in=shipped&f.region.in=gauteng&sort=created_at.asc&view-type=cards",
  );
  await openGrid(page, "/orders?f.total.neq=100000");
  await expect(
    pills(page).locator("[data-pill-field][data-active]"),
  ).toHaveCount(1);
  await expect(pills(page).locator('[data-pill="total"]')).toHaveText(
    /^Total: not equals /,
  );
  await expectCount(page, await apiCount("f.total.neq=100000"));
  expect(await urlPath(page)).toBe("/orders?f.total.neq=100000");
});

test("the cards fills the width and follows its most cards per row", async ({
  page,
}) => {
  await open(page, "/orders?view-type=cards");
  const scroller = page.locator("[data-part=cards-scroller]");
  const main = page.locator(".workspace-main");
  await expect(scroller.locator("[data-card]").first()).toBeVisible();
  const mainWidth = await main.evaluate((element) => element.clientWidth);
  expect(
    await scroller.evaluate((element) => element.clientWidth),
  ).toBeGreaterThan(mainWidth - 40);
  await expect(scroller).toHaveAttribute("data-columns", "4");
  const card = scroller.locator("[data-card]").first();
  await expect(card.locator("[data-order-card]")).toBeVisible();
  await expect(card.locator("[data-card-figure]")).toHaveText(/^R\s/);
  await expect(card.locator(".order-status")).toBeVisible();
  await page.locator('[data-columns-choice="2"]').click();
  await expect(scroller).toHaveAttribute("data-columns", "2");
  await expect(scroller.locator("[data-line='0'] [data-card]")).toHaveCount(2);
});

test("virtualised board columns page by 50", async ({ page }) => {
  await open(page, "/orders?view-type=board");
  const completed = page.locator("[data-column=completed]");
  await expect(completed).toHaveAttribute("data-loaded", "50");
  for (let n = 100; n <= 350; n += 50) {
    await completed.evaluate((element) =>
      element.scrollTo(0, element.scrollHeight),
    );
    await expect(completed).toHaveAttribute("data-loaded", String(n));
  }
  const mounted = Number(
    await completed.locator("[data-mounted]").getAttribute("data-mounted"),
  );
  expect(mounted).toBeGreaterThan(5);
  expect(mounted).toBeLessThan(30);
});

test("parts composed by hand stand alone over a client grid", async ({
  page,
}) => {
  const requests = countApiRequests(page);
  await openGrid(page, "/components");
  await expect(countValue(page)).toHaveAttribute("data-count", "60");
  await expect(page.locator("[data-row]").first()).toBeVisible();
  await pick(page, "category", "fruit", "grain");
  await expect(countValue(page)).toHaveAttribute("data-count", "40");
  const categories = new Set(
    await texts(page.locator(".fg-cell[data-field=category]")),
  );
  expect([...categories].sort()).toEqual(["Fruit", "Grain"]);
  await page.locator('[data-header-sort="price"]').click();
  await expect
    .poll(async () => {
      const prices = await page
        .locator(".fg-cell[data-field=price]")
        .evaluateAll((cells) =>
          cells
            .slice(0, 5)
            .map((cell) => Number(cell.textContent?.replace(/[^\d.]/g, ""))),
        );
      const sorted = [...prices].sort((a, b) => a - b);
      return (
        prices.join() === sorted.join() ||
        prices.join() === sorted.reverse().join()
      );
    })
    .toBe(true);
  const panel = await openFilter(page, "category");
  await panel.locator('[data-option="fruit"]').click();
  await closeFilter(page);
  await expect(countValue(page)).toHaveAttribute("data-count", "20");
  const start = await page
    .locator('[data-header="name"]')
    .evaluate((element) => Math.round(element.getBoundingClientRect().width));
  await dragBy(page, page.locator('[data-resize="name"]'), 60);
  await expectWidth(page, "name", start + 60);
  await expect(loaded(page)).toBeAttached();
  expect(requests()).toBe(0);
  await expect(page.locator("[data-part=query-readout]")).toHaveCount(0);
});
