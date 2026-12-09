import {
  apiCount,
  countValue,
  expect,
  expectCount,
  openGrid,
  pick,
  test,
  total,
  urlPath,
} from "./fixtures";

test("the default and Paid counts are exact, and totals run live", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await expectCount(page, await apiCount(""));
  const paid = await apiCount("f.status_code.in=paid");
  await pick(page, "status_code", "paid");
  await expectCount(page, paid);
  expect(await urlPath(page)).toBe("/orders?f.status_code.in=paid");
  await expect(total(page)).toHaveAttribute("data-total", "live");
  await expect(
    total(page).locator("[data-total-field=total] [data-total-sum]"),
  ).toHaveText(/\d/);
  await expect(
    total(page).locator("[data-total-field=item_count] [data-total-sum]"),
  ).toHaveText(/\d/);
});

test("Paid in a week counts the rows the server counts", async ({ page }) => {
  const query =
    "f.status_code.in=paid&f.created_at.between=2026-11-01T00:00:00.000000Z..2026-11-07T23:59:59.999999Z";
  await openGrid(page, `/orders?${query}`);
  const rows = await apiCount(query);
  expect(rows).toBeGreaterThan(0);
  await expectCount(page, rows);
});

test("an in-memory grid counts exactly and sums live", async ({ page }) => {
  await openGrid(page, "/memory?f.team.in=growth");
  await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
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
  const sum = page.locator(".fg-total-row [data-total-field=budget]");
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
