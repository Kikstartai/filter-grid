import {
  expect,
  expectAccessible,
  open,
  openFilter,
  openGrid,
  test,
} from "./fixtures";

test("the table view type has no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/orders?view-type=table");
  await expectAccessible(page);
});

for (const viewType of ["list", "cards"]) {
  test(`the ${viewType} view type has no serious accessibility violations`, async ({
    page,
  }) => {
    await openGrid(page, `/orders?view-type=${viewType}`);
    await expectAccessible(page);
  });
}

test("the board view type has no serious accessibility violations", async ({
  page,
}) => {
  await open(page, "/orders?view-type=board");
  await expect(page.locator("[data-column] [data-card]").first()).toBeVisible();
  await expectAccessible(page);
});

test("an open field filter menu has no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/orders?view-type=cards");
  await openFilter(page, "status_code");
  await expect(page.locator("[data-option=paid]")).toBeVisible();
  await expectAccessible(page);
});

test("the open Sort and Group menus have no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await page.locator("[data-part=sort-button]").click();
  await expect(page.locator("[data-part=sort-menu]")).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await page.locator("[data-part=group-button]").click();
  await expect(page.locator("[data-part=group-menu]")).toBeVisible();
  await expectAccessible(page);
});

test("the storefront's sidebar, slider and switch have no serious accessibility violations", async ({
  page,
}) => {
  await open(page, "/storefront?f.category.in=kitchen");
  await expect(page.locator("[data-part=filter-sidebar]")).toBeVisible();
  await expectAccessible(page);
});

test("an open column header menu has no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await page.locator("[data-header=total]").hover();
  await page.locator("[data-header-menu=total]").click();
  await expect(page.locator("[data-part=header-menu]")).toBeVisible();
  await expectAccessible(page, "[data-part=header-menu]");
});

test("the open Views panel with an applied preset has no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await page.locator("[data-part=saved-views-trigger]").click();
  const apply = page.locator(
    '[data-preset-view="Large orders"] [data-preset-apply]',
  );
  await apply.click();
  await expect(apply).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("list", { name: "Preset views" }).getByRole("button", {
      name: "Large orders",
      pressed: true,
    }),
  ).toBeVisible();
  await expectAccessible(page, "[data-part=saved-views]");
});

test("Edit mode has no serious accessibility violations", async ({ page }) => {
  await openGrid(page, "/editing");
  await page.locator("[data-edit-start]").click();
  await expect(page.locator("[data-part=edit-bar]")).toBeVisible();
  await expectAccessible(page);
});

test("the right-to-left page has no serious accessibility violations", async ({
  page,
}) => {
  await openGrid(page, "/rtl");
  await expectAccessible(page);
});
