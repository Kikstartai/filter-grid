import type { Page } from "@playwright/test";

import {
  apiCount,
  apiRows,
  attrs,
  bar,
  closeFilter,
  countValue,
  expect,
  expectCount,
  filterPanel,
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
import { readSentRequest } from "./grid-oracle";

test("a pill's filter and the Sort menu", async ({ page }) => {
  await openGrid(page, "/orders?f.status_code.in=paid&sort=total.desc");
  const panel = await openFilter(page, "status_code");
  await expect(panel.locator('[data-field="status_code"]')).toBeVisible();
  const disabled = panel.locator("[data-unavailable]");
  const unavailable = await disabled.count();
  for (const reason of await texts(disabled.locator("[data-field-reason]"))) {
    expect(reason).not.toBe("");
  }
  await expect(disabled.locator("[data-field-reason]")).toHaveCount(
    unavailable,
  );
  await closeFilter(page);
  await sortButton(page).click();
  await page.locator('[data-sort-entry="total:asc"]').click();
  await expect(page).toHaveURL(/sort=total\.asc/);
  await expect(sortButton(page)).toHaveText(/Sort: Total, lowest first/);
  await pills(page).locator('[data-pill-remove="status_code"]').click();
  await expect(page).not.toHaveURL(/f\.status_code/);
  await expectCount(page, await apiCount(""));
});

const activePills = (page: Page) =>
  pills(page).locator("[data-pill-field][data-active]");

test("pills and Clear all", async ({ page }) => {
  await openGrid(page, "/orders");
  await pick(page, "status_code", "shipped");
  await pick(page, "region", "gauteng");
  await expect(activePills(page)).toHaveCount(2);
  await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
  await pills(page).locator('[data-pill-remove="region"]').click();
  await expect(activePills(page)).toHaveCount(1);
  await expectCount(page, await apiCount("f.status_code.in=shipped"));
  await pills(page).locator("[data-pills-clear]").click();
  await expect(activePills(page)).toHaveCount(0);
  expect(await urlPath(page)).toBe("/orders");
  await expect(pills(page).locator("[data-pills-clear]")).toHaveCount(0);
  await expectCount(page, await apiCount(""));
});

test("several values per field", async ({ page }) => {
  await openGrid(page, "/orders");
  const [paid, shipped, refunded, failed] = await Promise.all(
    ["paid", "shipped", "refunded", "failed"].map((status) =>
      apiCount(`f.status_code.in=${status}`),
    ),
  );
  await pick(page, "status_code", "paid", "shipped");
  expect(await urlPath(page)).toBe(
    "/orders?f.status_code.in=paid&f.status_code.in=shipped",
  );
  await expect(pills(page).locator('[data-pill="status_code"]')).toHaveText(
    "Status: Paid, Shipped",
  );
  await expectCount(page, paid + shipped);
  await expect(total(page)).toHaveAttribute("data-total", "live");
  await expect(
    total(page).locator("[data-total-field=total] [data-total-sum]"),
  ).toHaveText(/\d/);
  await expect
    .poll(async () =>
      [
        ...new Set(
          await attrs(
            page.locator(".fg-cell[data-field=status_code] [data-value]"),
            "data-value",
          ),
        ),
      ].sort(),
    )
    .toEqual(["paid", "shipped"]);

  const panel = await openFilter(page, "status_code");
  await panel.locator('[data-option="paid"]').click();
  await closeFilter(page);
  expect(await urlPath(page)).toBe("/orders?f.status_code.in=shipped");
  await expectCount(page, shipped);
  await pick(page, "status_code", "refunded", "failed");
  await expectCount(page, shipped + refunded + failed);
  const cleared = await openFilter(page, "status_code");
  await cleared.locator('[data-filter="status_code.clear"]').click();
  await closeFilter(page);
  await expect(page).not.toHaveURL(/f\.status_code/);
  await expectCount(page, await apiCount(""));
});

test("several values restore from the URL and narrow the board", async ({
  page,
}) => {
  await openGrid(
    page,
    "/orders?f.region.in=gauteng&f.region.in=limpopo&f.status_code.in=paid",
  );
  await expect(pills(page).locator('[data-pill="region"]')).toHaveText(
    "Region: Gauteng, Limpopo",
  );
  await expectCount(
    page,
    await apiCount(
      "f.region.in=gauteng&f.region.in=limpopo&f.status_code.in=paid",
    ),
  );
  const regions = new Set(
    await texts(page.locator(".fg-cell[data-field=region]")),
  );
  expect([...regions].sort()).toEqual(["Gauteng", "Limpopo"]);
  await open(
    page,
    "/orders?view-type=board&f.status_code.in=paid&f.status_code.in=shipped",
  );
  await expect(page.locator("[data-column] [data-card]").first()).toBeVisible();
  await expect
    .poll(() => attrs(page.locator("[data-column]"), "data-column"))
    .toEqual(["shipped", "paid"]);
});

test("URL history", async ({ page }) => {
  await open(page, "/");
  await openGrid(page, "/orders");
  const start = await page.evaluate(() => history.length);
  await pick(page, "status_code", "paid");
  await pick(page, "region", "gauteng");
  await page.locator('[data-header-sort="created_at"]').click();
  await expect(page).toHaveURL(/sort=created_at\.asc/);
  await page.locator("[data-view-type=cards]").click();
  await expect(page).toHaveURL(/view-type=cards/);
  expect(await page.evaluate(() => history.length)).toBe(start + 4);

  await page.goBack();
  await expect(page).not.toHaveURL(/view-type=cards/);
  await expect(page.locator("[data-part=cards]")).toHaveCount(0);
  await page.goBack();
  await expect(page).not.toHaveURL(/sort=/);
  await page.goBack();
  await expect(page).not.toHaveURL(/f\.region/);
  await expect(activePills(page)).toHaveCount(1);
  await expectCount(page, await apiCount("f.status_code.in=paid"));
  await page.goBack();
  expect(await urlPath(page)).toBe("/orders");
  await expectCount(page, await apiCount(""));
  await page.goForward();
  expect(await urlPath(page)).toBe("/orders?f.status_code.in=paid");
  await expect(activePills(page)).toHaveCount(1);

  await openGrid(page, "/memory");
  const before = await page.evaluate(() => history.length);
  const box = bar(page).locator("[data-filter=search]");
  await box.fill("lerato mokoena");
  await expect(page).toHaveURL(/q=lerato/);
  await box.fill("lerato mok");
  await expect(page).toHaveURL(/q=lerato\+mok$/);
  expect(await page.evaluate(() => history.length)).toBe(before + 1);
  await box.press("Enter");
  await search(page, "lerato");
  await expect(page).toHaveURL(/q=lerato$/);
  expect(await page.evaluate(() => history.length)).toBe(before + 2);
  await page.goBack();
  await expect(page).toHaveURL(/q=lerato\+mok$/);
  await page.goBack();
  await expect(page).not.toHaveURL(/q=/);

  await open(page, "/");
  await page.locator('a[href="/orders?view-type=board"]').first().click();
  await expect(page).toHaveURL(/\/orders\?view-type=board$/);
  await expect(page.locator("[data-column]")).toHaveCount(7);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/orders\?view-type=board$/);
  await expect(page.locator("[data-column]")).toHaveCount(7);
});

test("search on the orders grid matches the customer name, and the server answers it", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  const input = bar(page).locator("[data-filter=search]");
  await expect(input).not.toHaveAttribute("aria-disabled", "true");
  await search(page, "mokoena");
  await expect(page).toHaveURL(/q=mokoena/);
  await expect
    .poll(async () => {
      const names = await texts(
        page.locator(".fg-cell[data-field=customer_name]"),
      );
      return names.length > 0 && names.every((name) => /mokoena/i.test(name));
    })
    .toBe(true);
  expect(await apiRows("q=mokoena&limit=1")).toHaveLength(1);
});

test("search on the in-memory grid matches, sorts and counts exactly", async ({
  page,
}) => {
  await openGrid(page, "/memory");
  await search(page, "lerato mokoena");
  await expect(page).toHaveURL(/q=lerato/);
  await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
  const matched = Number(await countValue(page).getAttribute("data-count"));
  expect(matched).toBeGreaterThan(0);
  expect(matched).toBeLessThan(400);
  await expect(loaded(page)).toHaveAttribute("data-value", String(matched));
  for (const name of await texts(
    page.locator(".fg-cell[data-field=assignee]"),
  )) {
    expect(name).toBe("Lerato Mokoena");
  }
  await page.locator('[data-header-sort="budget"]').click();
  await expect(page).toHaveURL(/sort=budget/);
  await expect
    .poll(async () => {
      const budgets = await page
        .locator(".fg-cell[data-field=budget]")
        .evaluateAll((cells) =>
          cells
            .slice(0, 6)
            .map((cell) => Number(cell.textContent?.replace(/[^\d.]/g, ""))),
        );
      const sorted = [...budgets].sort((a, b) => a - b);
      return (
        budgets.join() === sorted.join() ||
        budgets.join() === sorted.reverse().join()
      );
    })
    .toBe(true);

  await search(page, "123");
  await expect(countValue(page)).toHaveAttribute("data-count", "1");
  await expect(page.locator(".fg-cell[data-field=number]")).toHaveText(["123"]);
  await expect(total(page).first()).toHaveAttribute("data-total", "live");
});

test("customer picker", async ({ page }) => {
  await openGrid(page, "/orders");
  const panel = await openFilter(page, "customer_id");
  await panel.locator("[data-filter=customer_id]").click();
  await page.keyboard.type("mokoena");
  const items = page.locator("[data-slot=combobox-item]");
  await expect(items).toHaveCount(20);
  await items.first().click();
  await expect(page).toHaveURL(/f\.customer_id\.in=/);
  await expect(items).toHaveCount(20);
  await page
    .locator('[data-slot=combobox-item]:not([aria-selected="true"])')
    .first()
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new URLSearchParams(location.search).getAll("f.customer_id.in")
            .length,
      ),
    )
    .toBe(2);
  await page.keyboard.press("Escape");
  if ((await filterPanel(page).count()) > 0) {
    await closeFilter(page);
  }
  await expect(countValue(page)).toHaveAttribute("data-count", /\d+/);
  const pill = pills(page).locator('[data-pill="customer_id"]');
  await expect(pill).toHaveText(/^Customer: [^,]+, [^,]+$/);
  await page.reload();
  await expect(loaded(page)).toBeAttached();
  await expect(pill).toHaveText(/^Customer: [^,]+, [^,]+$/);
  const reopened = await openFilter(page, "customer_id");
  await expect(reopened.locator("[data-slot=combobox-chip]")).toHaveCount(2);
});

test("several customers in the URL read their labels in one option request", async ({
  page,
}) => {
  const rows = await apiRows("limit=40");
  const picked = [...new Set(rows.map((row) => String(row.customer_id)))].slice(
    0,
    6,
  );
  expect(picked).toHaveLength(6);
  const lookups: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    const sent = readSentRequest(url.href);
    if (
      url.pathname === "/api/orders/options" &&
      sent?.field === "customer_id" &&
      typeof sent.search === "object" &&
      sent.search?.values !== undefined
    ) {
      lookups.push(url.search);
    }
  });
  await openGrid(
    page,
    `/orders?${picked.map((id) => `f.customer_id.in=${id}`).join("&")}`,
  );
  const pill = pills(page).locator('[data-pill="customer_id"]');
  await expect(pill).toHaveText(/^Customer: .+ \+4$/);
  await expect.poll(() => lookups).toHaveLength(1);
  await expect
    .poll(async () => {
      const text = (await pill.textContent()) ?? "";
      return picked.filter((id) => text.includes(id));
    })
    .toEqual([]);
  expect(lookups).toHaveLength(1);
  for (const id of picked) {
    expect(lookups[0]).toContain(id);
  }
});
