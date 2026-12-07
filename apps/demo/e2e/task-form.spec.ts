import type { Page } from "@playwright/test";

import { expect, expectCount, openGrid, search, test } from "./fixtures";

const cell = (page: Page, row: number, field: string) =>
  page.locator(`[data-row="${row}"] [data-field="${field}"]`);
const save = (page: Page) => page.locator("[data-task-save]");

test("New row writes a task, and refresh shows it with the count one higher", async ({
  page,
}) => {
  await openGrid(page, "/editing");
  await expectCount(page, 120);
  await page.locator("[data-new-row]").click();
  const form = page.locator("[data-task-form=new]");
  await form.getByLabel("Title").fill("Write the release notes");
  await form.getByLabel("Owner").fill("Thandi Dube");
  await save(page).click();
  await expect(form).toBeHidden();
  await expectCount(page, 121);
  await search(page, "release notes");
  await expectCount(page, 1);
  await expect(cell(page, 0, "title")).toHaveText("Write the release notes");
  await expect(cell(page, 0, "number")).toHaveText("121");
});

test("Edit from the row actions menu writes the task, and patchRows updates the row in place", async ({
  page,
}) => {
  await openGrid(page, "/editing");
  await expect(cell(page, 0, "title")).toHaveText("Review pricing page");
  await page.locator("[data-row-actions]").first().click();
  await page
    .locator("[data-part=row-actions-menu]")
    .getByText("Edit", { exact: true })
    .click();
  const form = page.locator("[data-task-form=edit]");
  const title = form.getByLabel("Title");
  await expect(title).toHaveValue("Review pricing page");
  await title.fill("Review pricing page twice");
  await save(page).click();
  await expect(form).toBeHidden();
  await expect(cell(page, 0, "title")).toHaveText("Review pricing page twice");
  await expect(cell(page, 0, "number")).toHaveText("1");
  await expectCount(page, 120);
});

test("in Edit mode New row is disabled and rows have no Edit action", async ({
  page,
}) => {
  await openGrid(page, "/editing");
  await expect(page.locator("[data-row-actions]").first()).toBeVisible();
  await page.locator("[data-edit-start]").click();
  await expect(page).toHaveURL(/edit=1/);
  await expect(page.locator("[data-new-row]")).toBeDisabled();
  await expect(page.locator("[data-row-actions]")).toHaveCount(0);
});
