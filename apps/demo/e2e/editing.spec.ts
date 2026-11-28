import type { Locator, Page } from "@playwright/test";

import { countValue, expect, openGrid, test, total } from "./fixtures";

const FIRST_TITLE = "Review pricing page";

const cell = (page: Page, row: number, field: string) =>
  page.locator(`[data-row="${row}"] [data-field="${field}"]`);
const editor = (page: Page) => page.locator("[data-cell-editor]");
const changes = (page: Page) => page.locator("[data-edit-changes]");
const editBar = (page: Page) => page.locator("[data-part=edit-bar]");
const save = (page: Page) => page.locator("[data-edit-save]");
const prompt = (page: Page) => page.locator("[data-part=edit-prompt]");

async function startEditing(page: Page) {
  await openGrid(page, "/editing");
  await page.locator("[data-edit-start]").click();
  await expect(editBar(page)).toBeVisible();
  await expect(page).toHaveURL(/edit=1/);
}

async function expectChanges(page: Page, count: number) {
  await expect(changes(page)).toHaveAttribute(
    "data-edit-changes",
    String(count),
  );
}

async function expectActive(page: Page, row: number, field: string) {
  await expect(cell(page, row, field)).toHaveAttribute("data-active", "");
  await expect(cell(page, row, field)).toBeFocused();
}

async function summary(page: Page): Promise<string[]> {
  return [
    (await countValue(page).getAttribute("data-count")) ?? "",
    await total(page).innerText(),
  ];
}

async function caret(input: Locator): Promise<number | null> {
  return input.evaluate((el: HTMLInputElement) => el.selectionStart);
}

test("journey 1: typed drafts mark their cells and nothing else moves", async ({
  page,
}) => {
  await startEditing(page);
  const before = await summary(page);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Tab");
  await page.keyboard.type("World");
  await page.keyboard.press("Enter");
  await expect(cell(page, 0, "title")).toHaveText("Hello");
  await expect(cell(page, 0, "note")).toHaveText("World");
  await expect(cell(page, 0, "title")).toHaveAttribute("data-edit", "changed");
  await expect(cell(page, 0, "note")).toHaveAttribute("data-edit", "changed");
  await expect(page.locator("[data-edit]")).toHaveCount(2);
  await expectChanges(page, 2);
  await expect(changes(page)).toHaveText("2 changes");
  await expectActive(page, 1, "note");
  expect(await summary(page)).toEqual(before);
});

test("journey 2: Save writes the drafts, ends Edit mode and reloads", async ({
  page,
}) => {
  await startEditing(page);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Tab");
  await page.keyboard.type("World");
  await page.keyboard.press("Enter");
  await expectChanges(page, 2);
  await save(page).click();
  await expect(editBar(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/edit=1/);
  await expect(page.locator("[data-edit]")).toHaveCount(0);
  await expect(cell(page, 0, "title")).toHaveText("Hello");
  await expect(cell(page, 0, "note")).toHaveText("World");
  await expect(countValue(page)).toHaveAttribute("data-count", "120");
  await page.locator("[data-filter=search]").fill("Hello");
  await page.locator("[data-filter=search]").press("Enter");
  await expect(countValue(page)).toHaveAttribute("data-count", "1");
  await expect(cell(page, 0, "note")).toHaveText("World");
});

test("journey 3: Cancel drops the drafts and ends Edit mode", async ({
  page,
}) => {
  await startEditing(page);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Gone");
  await page.keyboard.press("Enter");
  await expect(cell(page, 0, "title")).toHaveText("Gone");
  await page.locator("[data-edit-cancel]").click();
  await expect(editBar(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/edit=1/);
  await expect(cell(page, 0, "title")).toHaveText(FIRST_TITLE);
  await expect(cell(page, 1, "title")).toHaveAttribute("data-active", "");
});

test("journey 4: a query change or Back with drafts asks first", async ({
  page,
}) => {
  await startEditing(page);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Kept");
  await page.keyboard.press("Enter");
  await expectChanges(page, 1);

  await page.locator('[data-facet="active"]').click();
  await expect(prompt(page)).toContainText("You have 1 unsaved change");
  await page.locator("[data-edit-prompt=keep]").click();
  await expect(prompt(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/f\.status/);
  await expect(countValue(page)).toHaveAttribute("data-count", "120");
  await expect(cell(page, 0, "title")).toHaveText("Kept");
  await expectChanges(page, 1);

  await page.locator('[data-facet="active"]').click();
  await page.locator("[data-edit-prompt=save]").click();
  await expect(prompt(page)).toHaveCount(0);
  await expect(page).toHaveURL(/f\.status\.any_of=active/);
  await expect(page).toHaveURL(/edit=1/);
  await expect(editBar(page)).toBeVisible();
  await expectChanges(page, 0);
  await expect(countValue(page)).toHaveAttribute("data-count", "22");
  await page.locator('[data-facet="active"]').click();
  await expect(page).not.toHaveURL(/f\.status/);
  await expect(cell(page, 0, "title")).toHaveText("Kept");

  await page.locator('[data-facet="active"]').click();
  await expect(page).toHaveURL(/f\.status\.any_of=active/);
  const filtered = await cell(page, 0, "title").innerText();
  await cell(page, 0, "title").click();
  await page.keyboard.type("Dropped");
  await page.keyboard.press("Enter");
  await expectChanges(page, 1);
  await page.goBack();
  await expect(prompt(page)).toContainText("You have 1 unsaved change");
  await page.locator("[data-edit-prompt=discard]").click();
  await expect(prompt(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/f\.status/);
  await expectChanges(page, 0);
  await expect(countValue(page)).toHaveAttribute("data-count", "120");
  await expect(page.getByText("Dropped")).toHaveCount(0);
  await page.locator('[data-facet="active"]').click();
  await expect(cell(page, 0, "title")).toHaveText(filtered);
});

test("journey 5: a read-only cell takes no typing and says why", async ({
  page,
}) => {
  await startEditing(page);
  const owner = cell(page, 0, "owner");
  const before = await owner.innerText();
  await expect(owner).toHaveAttribute("aria-readonly", "true");
  await expect(page.locator('[data-header-lock="owner"]')).toBeVisible();
  await owner.click();
  await page.keyboard.type("Nope");
  await expect(editor(page)).toHaveCount(0);
  await expect(owner).toHaveText(before);
  await expect(page.locator("[data-part=edit-reason]")).toHaveText(
    "Owner can't be edited.",
  );
  await expectChanges(page, 0);
  await cell(page, 0, "status").click();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator("[data-part=edit-reason]")).toHaveText(
    "Status can't be edited here yet.",
  );
});

test("journey 6: a cell changed elsewhere conflicts at Save until Keep mine", async ({
  page,
}) => {
  await startEditing(page);
  await page.locator("[data-change-elsewhere]").click();
  const theirs = `${FIRST_TITLE} (changed elsewhere)`;
  await expect(page.locator("[data-changed-elsewhere]")).toContainText(theirs);
  await expect(cell(page, 0, "title")).toHaveText(FIRST_TITLE);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Mine");
  await page.keyboard.press("Enter");
  await save(page).click();
  await expect(editBar(page)).toBeVisible();
  await expect(cell(page, 0, "title")).toHaveAttribute("data-edit", "conflict");
  await expect(cell(page, 0, "title")).toHaveText(theirs);
  await expect(page.locator("[data-edit-problems]")).toHaveText("1 to fix");
  await expect(save(page)).toHaveAttribute("data-held", "");
  await expectActive(page, 0, "title");
  await page.locator('[data-edit-keep-mine="cell"]').click();
  await expect(cell(page, 0, "title")).toHaveAttribute("data-edit", "changed");
  await expect(cell(page, 0, "title")).toHaveText("Mine");
  await save(page).click();
  await expect(editBar(page)).toHaveCount(0);
  await expect(cell(page, 0, "title")).toHaveText("Mine");
});

test("journey 7: Escape cancels a caret-mode edit in one press", async ({
  page,
}) => {
  await startEditing(page);
  await cell(page, 0, "title").click();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveValue(FIRST_TITLE);
  await expect(editor(page)).toHaveAttribute("data-mode", "caret");
  await page.keyboard.type("!");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("?");
  await expect(editor(page)).toHaveValue("Review pricing pag?e!");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
  await expect(cell(page, 0, "title")).toHaveText(FIRST_TITLE);
  await expectActive(page, 0, "title");
  await expect(page.locator("[data-edit]")).toHaveCount(0);
  await expectChanges(page, 0);
  await expect(editBar(page)).toBeVisible();
});

test("journey 8: Right saves in typing mode and moves the caret after F2", async ({
  page,
}) => {
  await startEditing(page);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Ab");
  await expect(editor(page)).toHaveAttribute("data-mode", "typing");
  await page.keyboard.press("ArrowRight");
  await expect(cell(page, 0, "title")).toHaveText("Ab");
  await expect(cell(page, 0, "title")).toHaveAttribute("data-edit", "changed");
  await expectActive(page, 0, "note");
  await page.keyboard.press("F2");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("xyz");
  await page.keyboard.press("ArrowLeft");
  await expect(editor(page)).toBeFocused();
  expect(await caret(editor(page))).toBe(2);
  await expect(cell(page, 0, "note")).toHaveAttribute("data-editing", "");
  await expectChanges(page, 1);
});

test("journey 9: Ctrl+S on a selected cell saves the drafts", async ({
  page,
}) => {
  await startEditing(page);
  await cell(page, 2, "title").click();
  await page.keyboard.type("Saved by key");
  await page.keyboard.press("Enter");
  await expectChanges(page, 1);
  await page.keyboard.press("Control+s");
  await expect(editBar(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/edit=1/);
  await expect(cell(page, 2, "title")).toHaveText("Saved by key");
  await expect(page.locator("[data-edit]")).toHaveCount(0);
});
