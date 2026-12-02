import {
  apiCount,
  countValue,
  expect,
  expectCount,
  openGrid,
  pick,
  test,
  texts,
  total,
  urlPath,
} from "./fixtures";

test("the default and Paid counts are capped, and facet counts and totals are unavailable", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await expectCount(page, 10000);
  await expect(countValue(page)).toHaveText(/^10\s000\+ rows$/);
  const facets = await texts(page.locator("[data-facet]"));
  expect(facets[0]).toBe("All");
  expect(facets).toHaveLength(8);
  await expect(page.locator(".qg-facet-note")).toHaveText(
    "No index answers these counts, so they are not shown.",
  );
  const paid = await apiCount(page, "f.status_code.any_of=paid");
  await pick(page, "status_code", "paid");
  await expectCount(page, paid);
  expect(await urlPath(page)).toBe("/orders?f.status_code.any_of=paid");
  await expect(total(page)).toHaveAttribute("data-total", "unavailable");
  await expect(total(page)).toContainText(
    "No index answers totals on this grid.",
  );
  await expect(total(page).locator("[data-total-sum]")).toHaveCount(0);
});

test("facet counts hide once another filter is active", async ({ page }) => {
  await openGrid(page, "/orders?f.region.any_of=gauteng");
  await expect(page.locator("[data-facet]").first()).toBeVisible();
  await expect(page.locator("[data-facet-count]").first()).toBeEmpty();
  for (const count of await texts(page.locator("[data-facet-count]"))) {
    expect(count).toBe("");
  }
  await expect(page.locator(".qg-facet-note")).not.toBeEmpty();
});

test("a capped count stays capped: Exact count is unavailable with its reason and the server refuses it", async ({
  page,
}) => {
  await openGrid(
    page,
    "/orders?f.status_code.any_of=paid&f.total.between=20000..60000&sort=total.desc",
  );
  await expectCount(page, 10000);
  await expect(countValue(page)).toHaveText(/^10\s000\+ rows$/);
  await expect(total(page)).toHaveAttribute("data-total", "unavailable");
  const exact = page.locator("[data-count-exact]");
  await expect(exact).toHaveAttribute("aria-disabled", "true");
  await expect(exact).toHaveAttribute(
    "aria-description",
    "No index answers an exact count on this grid.",
  );
  await exact.click({ force: true });
  await expectCount(page, 10000);
  const refused = await page.request.get(
    "/api/orders/count?f.status_code.any_of=paid&exact=1",
  );
  expect(refused.status()).toBe(400);
  expect(await refused.json()).toMatchObject({ code: "count_unindexed" });
});

test("Paid in a week counts under the cap, with no Exact count to ask for", async ({
  page,
}) => {
  await openGrid(
    page,
    "/orders?f.status_code.any_of=paid&f.created_at.between=2026-11-01T00:00:00.000000Z..2026-11-07T23:59:59.999999Z",
  );
  await expect(countValue(page)).toHaveAttribute("data-count-source", "capped");
  const rows = await countValue(page).getAttribute("data-count");
  expect(Number(rows)).toBeGreaterThan(0);
  expect(Number(rows)).toBeLessThan(10000);
  await expect(countValue(page)).not.toContainText("+");
  await expect(page.locator("[data-count-exact]")).toHaveCount(0);
});

test("an in-memory grid counts exactly and sums live", async ({ page }) => {
  await openGrid(page, "/memory?f.team.any_of=growth");
  await expect(countValue(page)).toHaveAttribute("data-count-source", "exact");
  await expect(total(page).first()).toHaveAttribute("data-total", "live");
  await expect(
    total(page).locator("[data-total-field=budget] [data-total-sum]"),
  ).toHaveText(/\d/);
});

test("the totals row keeps each sum under its column while the grid scrolls sideways", async ({
  page,
}) => {
  await openGrid(page, "/memory");
  const header = page.locator('[data-header="budget"]');
  const sum = page.locator(".qg-total-row [data-total-field=budget]");
  await expect(sum.locator("[data-total-sum]")).toBeVisible();
  const startOf = async () => {
    const [head, cell] = await Promise.all([
      header.boundingBox(),
      sum.boundingBox(),
    ]);
    return [head?.x, cell?.x];
  };
  const [before, beforeCell] = await startOf();
  expect(beforeCell).toBe(before);
  await page
    .locator("[data-part=grid-scroller]")
    .evaluate((element) => element.scrollBy({ left: 300 }));
  await expect.poll(startOf).not.toEqual([before, beforeCell]);
  const [after, afterCell] = await startOf();
  expect(afterCell).toBe(after);
  await expect(page.locator("[data-part=grid-total-caption]")).toHaveCount(0);
});
