import {
  expect,
  openGrid,
  ORDERS_ROWS_PATH,
  pick,
  pills,
  test,
  urlPath,
  watchUrl,
} from "./fixtures";

test("Back and Forward restore the query with one rows request each, and write nothing back", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await pick(page, "status_code", "paid");
  await page.waitForLoadState("networkidle");
  const watched = await watchUrl(page, ORDERS_ROWS_PATH);
  const pill = pills(page).locator(
    '[data-pill-field="status_code"][data-active]',
  );

  await page.goBack();
  await expect(pill).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(await urlPath(page)).toBe("/orders");
  expect(watched.rows).toHaveLength(1);
  expect(
    watched.rows[0].filters.some((filter) => filter.field === "status_code"),
  ).toBe(false);

  await page.goForward();
  await expect(pill).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await urlPath(page)).toBe("/orders?f.status_code.in=paid");
  expect(watched.rows).toHaveLength(2);
  expect(watched.rows[1].filters).toContainEqual({
    field: "status_code",
    op: "in",
    values: ["paid"],
  });
  expect(await watched.changes()).toEqual([]);
});
