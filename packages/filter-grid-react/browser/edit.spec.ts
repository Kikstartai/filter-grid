import type { Page } from "@playwright/test";

import { expect, expectCount, openGrid, test } from "./fixtures.ts";

const FIRST_TITLE = "Apple 1";
const THEIRS = `${FIRST_TITLE} (changed elsewhere)`;

const cell = (page: Page, row: number, field: string) =>
  page.locator(`[data-row="${row}"] [data-field="${field}"]`);
const editBar = (page: Page) => page.locator("[data-part=edit-bar]");
const save = (page: Page) => page.locator("[data-edit-save]");
const conflict = (page: Page) => page.locator("[data-part=edit-conflict]");

async function startEditing(page: Page) {
  await openGrid(page, "/edit");
  await page.locator("[data-edit-start]").click();
  await expect(editBar(page)).toBeVisible();
  await expect(page).toHaveURL(/edit=1/);
}

async function expectChanges(page: Page, count: number) {
  await expect(page.locator("[data-edit-changes]")).toHaveAttribute(
    "data-edit-changes",
    String(count),
  );
}

async function draftAfterChangeElsewhere(page: Page) {
  await page.locator("[data-change-elsewhere]").click();
  await expect(page.locator("[data-changed-elsewhere]")).toHaveText(THEIRS);
  await expect(cell(page, 0, "title")).toHaveText(FIRST_TITLE);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Mine");
  await page.keyboard.press("Enter");
  await expectChanges(page, 1);
  await save(page).click();
  await expect(editBar(page)).toBeVisible();
  await expect(cell(page, 0, "title")).toHaveAttribute("data-edit", "conflict");
  await expect(cell(page, 0, "title")).toHaveText(THEIRS);
  await expect(
    conflict(page).locator("[data-edit-conflict-reason]"),
  ).toHaveText(`Changed elsewhere to ${THEIRS}.`);
}

test("typed drafts are saved: Edit mode ends and the grid reads the saved values back", async ({
  page,
}) => {
  await startEditing(page);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Enter");
  await cell(page, 1, "owner").click();
  await page.keyboard.type("Zanele");
  await page.keyboard.press("Enter");
  await expect(cell(page, 0, "title")).toHaveAttribute("data-edit", "changed");
  await expect(cell(page, 1, "owner")).toHaveAttribute("data-edit", "changed");
  await expectChanges(page, 2);
  await save(page).click();
  await expect(editBar(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/edit=1/);
  await expect(page.locator("[data-edit]")).toHaveCount(0);
  await expect(cell(page, 0, "title")).toHaveText("Hello");
  await expect(cell(page, 1, "owner")).toHaveText("Zanele");
  await page.locator("[data-filter=search]").fill("Hello");
  await page.locator("[data-filter=search]").press("Enter");
  await expectCount(page, 1);
  await expect(cell(page, 0, "number")).toHaveText("1");
});

test("a cell changed elsewhere conflicts at Save, and Keep mine saves my value over theirs", async ({
  page,
}) => {
  await startEditing(page);
  await draftAfterChangeElsewhere(page);
  await expect(save(page)).toHaveAttribute("data-unavailable", "");
  await conflict(page).locator('[data-edit-keep-mine="popover"]').click();
  await expect(conflict(page)).toHaveCount(0);
  await expect(cell(page, 0, "title")).toHaveAttribute("data-edit", "changed");
  await expect(cell(page, 0, "title")).toHaveText("Mine");
  await save(page).click();
  await expect(editBar(page)).toHaveCount(0);
  await expect(cell(page, 0, "title")).toHaveText("Mine");
});

test("a cell changed elsewhere conflicts at Save, and Take theirs drops my value", async ({
  page,
}) => {
  await startEditing(page);
  await draftAfterChangeElsewhere(page);
  await page.locator('[data-edit-take-theirs="popover"]').click();
  await expect(cell(page, 0, "title")).not.toHaveAttribute("data-edit");
  await expect(cell(page, 0, "title")).toHaveText(THEIRS);
  await expectChanges(page, 0);
  await expect(conflict(page)).toHaveCount(0);
});
