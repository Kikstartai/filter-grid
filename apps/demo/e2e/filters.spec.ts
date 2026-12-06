import {
  apiCount,
  apiRows,
  attrs,
  bar,
  countValue,
  expect,
  expectCount,
  loaded,
  open,
  openGrid,
  pick,
  search,
  test,
  texts,
  total,
  urlPath,
} from "./fixtures";

test("filter sidebar", async ({ page }) => {
  await openGrid(page, "/orders?f.status_code.in=paid&sort=total.desc");
  await page.locator("[data-part=filter-sidebar-trigger]").click();
  const sidebar = page.locator("[data-part=filter-sidebar]");
  await expect(sidebar.locator('[data-field="status_code"]')).toBeVisible();
  const disabled = sidebar.locator("[data-unavailable]");
  const unavailable = await disabled.count();
  for (const reason of await texts(disabled.locator("[data-field-reason]"))) {
    expect(reason).not.toBe("");
  }
  await expect(disabled.locator("[data-field-reason]")).toHaveCount(
    unavailable,
  );
  await sidebar.locator("[data-sort=direction]").click();
  await expect(page).toHaveURL(/sort=total\.asc/);
  await expect(
    page.locator("[data-chip]").filter({ hasText: "Total" }),
  ).toContainText("↑");
  await sidebar.locator("[data-filter-clear=status_code]").click();
  await expect(page).not.toHaveURL(/f\.status_code/);
  await expectCount(page, 10000);
  await page.locator("[data-sidebar-close]").click();
  await expect(sidebar).toBeHidden();
});

test("chips and Reset", async ({ page }) => {
  await openGrid(page, "/orders");
  await pick(page, "status_code", "shipped");
  await pick(page, "region", "gauteng");
  await expect(page.locator("[data-chip]")).toHaveCount(3);
  await expect(countValue(page)).toHaveAttribute("data-count-source", /.+/);
  await page.locator('[data-chip-remove="filter:region:in"]').click();
  await expect(page.locator("[data-chip]")).toHaveCount(2);
  await expectCount(page, await apiCount("f.status_code.in=shipped"));
  await page.locator("[data-chips-reset]").click();
  await expect(page.locator("[data-chip]")).toHaveCount(1);
  expect(await urlPath(page)).toBe("/orders");
  await expect(page.locator("[data-chips-reset]")).toBeDisabled();
  await expectCount(page, 10000);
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
  await expect(bar(page).locator("[data-filter=status_code]")).toContainText(
    "Paid",
  );
  const chip = page.locator('[data-chip="filter:status_code:in"]');
  await expect(chip.locator(".qg-chip-value")).toHaveCount(2);
  await expect
    .poll(() => attrs(chip.locator("[data-chip-remove]"), "data-chip-value"))
    .toEqual(["paid", "shipped"]);
  await expectCount(page, Math.min(paid + shipped, 10000));
  await expect(total(page)).toHaveAttribute("data-total", "live");
  await expect(
    total(page).locator("[data-total-field=total] [data-total-sum]"),
  ).toHaveText(/\d/);
  await expect
    .poll(() =>
      attrs(page.locator('[data-facet][aria-pressed="true"]'), "data-facet"),
    )
    .toEqual(["shipped", "paid"]);
  await expect
    .poll(async () =>
      [
        ...new Set(
          await attrs(
            page.locator(".qg-cell[data-field=status_code] [data-value]"),
            "data-value",
          ),
        ),
      ].sort(),
    )
    .toEqual(["paid", "shipped"]);

  await page
    .locator(
      '[data-chip-remove="filter:status_code:in"][data-chip-value="paid"]',
    )
    .click();
  expect(await urlPath(page)).toBe("/orders?f.status_code.in=shipped");
  await expectCount(page, shipped);
  await page.locator('[data-facet="refunded"]').click();
  await expect(page).toHaveURL(/refunded/);
  await page.locator('[data-facet="failed"]').click();
  await expect(page).toHaveURL(/failed/);
  await expectCount(page, Math.min(shipped + refunded + failed, 10000));
  await page.locator('[data-facet=""]').click();
  await expect(page).not.toHaveURL(/f\.status_code/);
  await expectCount(page, 10000);
});

test("several values restore from the URL and narrow the board", async ({
  page,
}) => {
  await openGrid(
    page,
    "/orders?f.region.in=gauteng&f.region.in=limpopo&f.status_code.in=paid",
  );
  await expect(
    page.locator('[data-chip="filter:region:in"] .qg-chip-value'),
  ).toHaveCount(2);
  await expectCount(
    page,
    await apiCount(
      "f.region.in=gauteng&f.region.in=limpopo&f.status_code.in=paid",
    ),
    "capped",
  );
  const regions = new Set(
    await texts(page.locator(".qg-cell[data-field=region]")),
  );
  expect([...regions].sort()).toEqual(["Gauteng", "Limpopo"]);
  await open(
    page,
    "/orders?layout=board&f.status_code.in=paid&f.status_code.in=shipped",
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
  await page.locator("[data-layout=list]").click();
  await expect(page).toHaveURL(/layout=list/);
  expect(await page.evaluate(() => history.length)).toBe(start + 4);

  await page.goBack();
  await expect(page).not.toHaveURL(/layout=list/);
  await expect(page.locator("[data-part=list]")).toHaveCount(0);
  await page.goBack();
  await expect(page).not.toHaveURL(/sort=/);
  await page.goBack();
  await expect(page).not.toHaveURL(/f\.region/);
  await expect(page.locator("[data-chip]")).toHaveCount(2);
  await expectCount(page, await apiCount("f.status_code.in=paid"));
  await page.goBack();
  expect(await urlPath(page)).toBe("/orders");
  await expectCount(page, 10000);
  await page.goForward();
  expect(await urlPath(page)).toBe("/orders?f.status_code.in=paid");
  await expect(
    page.locator('[data-chip="filter:status_code:in"]'),
  ).toBeVisible();

  await openGrid(page, "/memory");
  const before = await page.evaluate(() => history.length);
  await search(page, "lerato mokoena");
  await expect(page).toHaveURL(/q=lerato/);
  await search(page, "lerato mok");
  await expect(page).toHaveURL(/q=lerato\+mok$/);
  expect(await page.evaluate(() => history.length)).toBe(before);

  await open(page, "/");
  await page.locator('a[href="/orders?layout=board"]').first().click();
  await expect(page).toHaveURL(/\/orders\?layout=board$/);
  await expect(page.locator("[data-column]")).toHaveCount(7);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/orders\?layout=board$/);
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
        page.locator(".qg-cell[data-field=customer_name]"),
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
  await expect(countValue(page)).toHaveAttribute("data-count-source", "exact");
  const matched = Number(await countValue(page).getAttribute("data-count"));
  expect(matched).toBeGreaterThan(0);
  expect(matched).toBeLessThan(400);
  await expect(loaded(page)).toHaveAttribute("data-value", String(matched));
  for (const name of await texts(
    page.locator(".qg-cell[data-field=assignee]"),
  )) {
    expect(name).toBe("Lerato Mokoena");
  }
  await page.locator('[data-header-sort="budget"]').click();
  await expect(page).toHaveURL(/sort=budget/);
  await expect
    .poll(async () => {
      const budgets = await page
        .locator(".qg-cell[data-field=budget]")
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
  await expect(page.locator(".qg-cell[data-field=number]")).toHaveText(["123"]);
  await expect(total(page).first()).toHaveAttribute("data-total", "live");
});

test("customer picker", async ({ page }) => {
  await openGrid(page, "/orders");
  await bar(page).locator("[data-filter=customer_id]").click();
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
  await expect(countValue(page)).toHaveAttribute("data-count", /\d+/);
  const chip = page.locator('[data-chip="filter:customer_id:in"]');
  await expect(chip.locator(".qg-chip-value")).toHaveCount(2);
  await page.reload();
  await expect(chip.locator(".qg-chip-value")).toHaveCount(2);
  await expect(bar(page).locator("[data-slot=combobox-chip]")).toHaveCount(2);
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
    const search = decodeURIComponent(url.search);
    if (url.pathname.endsWith("/order_customers") && search.includes(".in.(")) {
      lookups.push(search);
    }
  });
  await openGrid(
    page,
    `/orders?${picked.map((id) => `f.customer_id.in=${id}`).join("&")}`,
  );
  const chip = page.locator('[data-chip="filter:customer_id:in"]');
  await expect(chip.locator(".qg-chip-value")).toHaveCount(6);
  await expect.poll(() => lookups).toHaveLength(1);
  await expect
    .poll(async () =>
      (await texts(chip.locator(".qg-chip-value"))).filter((text) =>
        picked.includes(text),
      ),
    )
    .toEqual([]);
  expect(lookups).toHaveLength(1);
  for (const id of picked) {
    expect(lookups[0]).toContain(id);
  }
});
