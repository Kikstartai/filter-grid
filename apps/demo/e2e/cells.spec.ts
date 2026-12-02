import { expect, openGrid, test } from "./fixtures";

test("the application's cells, kept apart from the def, draw in the grid, the cards and the restyled page", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await expect(page.locator(".qg-cell .order-status").first()).toBeVisible();
  await openGrid(page, "/orders?layout=list");
  await expect(page.locator("[data-card] .order-status").first()).toBeVisible();
  await openGrid(page, "/restyled");
  await expect(page.locator(".qg-cell .order-status").first()).toBeVisible();
  await openGrid(page, "/features");
  await expect(page.locator("a.qg-link-cell").first()).toHaveAttribute(
    "href",
    /^\/memory\?f\.assignee\.any_of=/,
  );
});
