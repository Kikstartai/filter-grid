import { expect, openGrid, pick, test, urlPath, watchUrl } from "./fixtures";

test("Back and Forward restore the query with one rows request each, and write nothing back", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await pick(page, "status_code", "paid");
  await page.waitForLoadState("networkidle");
  const watched = await watchUrl(page, "/api/orders");
  const chip = page.locator('[data-chip="filter:status_code:any_of"]');

  await page.goBack();
  await expect(chip).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(await urlPath(page)).toBe("/orders");
  expect(watched.rows).toHaveLength(1);
  expect(watched.rows[0]).not.toContain("status_code");

  await page.goForward();
  await expect(chip).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await urlPath(page)).toBe("/orders?f.status_code.any_of=paid");
  expect(watched.rows).toHaveLength(2);
  expect(watched.rows[1]).toContain("status_code");
  expect(await watched.changes()).toEqual([]);
});
