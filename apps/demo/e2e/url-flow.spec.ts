import {
  expect,
  openGrid,
  ORDERS_ROWS_PATH,
  pick,
  test,
  urlPath,
  watchUrl,
} from "./fixtures";

function readFilter(search: string): string {
  return new URLSearchParams(search).get("or") ?? "";
}

test("Back and Forward restore the query with one rows request each, and write nothing back", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await pick(page, "status_code", "paid");
  await page.waitForLoadState("networkidle");
  const watched = await watchUrl(page, ORDERS_ROWS_PATH);
  const chip = page.locator('[data-chip="filter:status_code:in"]');

  await page.goBack();
  await expect(chip).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(await urlPath(page)).toBe("/orders");
  expect(watched.rows).toHaveLength(1);
  expect(readFilter(watched.rows[0])).not.toContain("status_code.in.");

  await page.goForward();
  await expect(chip).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await urlPath(page)).toBe("/orders?f.status_code.in=paid");
  expect(watched.rows).toHaveLength(2);
  expect(readFilter(watched.rows[1])).toContain('status_code.in.("paid")');
  expect(await watched.changes()).toEqual([]);
});
