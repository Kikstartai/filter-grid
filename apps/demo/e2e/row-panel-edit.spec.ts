import type { Page } from "@playwright/test";

import { expect, groupButton, openGrid, test } from "./fixtures";

const FIRST_KEY = "00000000-0000-7000-9000-000000000001";
const SECOND_KEY = "00000000-0000-7000-9000-000000000002";

const panel = (page: Page) => page.locator("[data-part=row-panel]");
const button = (page: Page, name: string) =>
  page.locator(`[data-row-panel="${name}"]`);
const editor = (page: Page, field: string) =>
  panel(page).locator(`[data-panel-editor="${field}"]`);
const panelValue = (page: Page, field: string) =>
  panel(page).locator(`[data-panel-field="${field}"] dd`);
const prompt = (page: Page) => page.locator("[data-part=edit-prompt]");
const cell = (page: Page, row: number, field: string) =>
  page.locator(`[data-row="${row}"] [data-field="${field}"]`);
const saveCount = (page: Page) => page.locator("[data-save-count]");
const gridEdit = (page: Page) => page.locator("[data-edit-start]");

function openKey(page: Page): string | null {
  return new URL(page.url()).searchParams.get("row");
}

async function openFirstRow(page: Page) {
  await page.locator("[data-row-open]").first().click();
  await expect(panel(page)).toBeVisible();
  expect(openKey(page)).toBe(FIRST_KEY);
}

async function startPanelEdit(page: Page) {
  await button(page, "edit").click();
  await expect(editor(page, "title")).toBeVisible();
}

async function retypeTitle(page: Page, text: string) {
  await editor(page, "title").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(text);
}

test.describe("the editable row panel on /editing", () => {
  test("journey 4 of the composition: the application's body edits a field under its heading through a RowPanelField, and the grid shows it", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await openFirstRow(page);
    const notes = panel(page).locator('[data-panel-group="Notes"]');
    await expect(notes.getByRole("heading", { name: "Notes" })).toBeVisible();
    await startPanelEdit(page);
    const note = notes.locator('[data-panel-editor="note"]');
    await expect(note).toHaveAccessibleName("Note");
    await note.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Composed");
    await button(page, "save").click();
    await expect(editor(page, "note")).toHaveCount(0);
    await expect(panelValue(page, "note")).toHaveText("Composed");
    await expect(cell(page, 0, "note")).toHaveText("Composed");
  });

  test("journey 1: Edit, retype the title and Ctrl+Enter saves it in one request", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await expect(saveCount(page)).toHaveAttribute("data-save-count", "0");
    await openFirstRow(page);
    await startPanelEdit(page);
    await retypeTitle(page, "Hello");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(editor(page, "title")).toHaveCount(0);
    await expect(button(page, "edit")).toBeVisible();
    await expect(panelValue(page, "title")).toHaveText("Hello");
    await expect(cell(page, 0, "title")).toHaveText("Hello");
    await expect(saveCount(page)).toHaveAttribute("data-save-count", "1");
    await expect(
      page.getByRole("status").filter({ hasText: "Saved 1 change." }),
    ).toHaveCount(1);
  });

  test("journey 2: Next asks first, Keep editing stays, Discard moves on, and the grid's Down leaves a drafted panel where it is", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await openFirstRow(page);
    await startPanelEdit(page);
    await retypeTitle(page, "Draft title");
    await button(page, "next").click();
    await expect(prompt(page)).toBeVisible();
    await expect(prompt(page)).toContainText("You have 1 unsaved change");
    await page.locator('[data-edit-prompt="keep"]').click();
    await expect(prompt(page)).toHaveCount(0);
    expect(openKey(page)).toBe(FIRST_KEY);
    await expect(editor(page, "title")).toHaveValue("Draft title");
    await button(page, "next").click();
    await page.locator('[data-edit-prompt="discard"]').click();
    await expect.poll(() => openKey(page)).toBe(SECOND_KEY);
    await expect(editor(page, "title")).toHaveCount(0);
    await expect(button(page, "edit")).toBeVisible();

    await page.locator("[data-row-open]").first().click();
    await expect.poll(() => openKey(page)).toBe(FIRST_KEY);
    await startPanelEdit(page);
    await retypeTitle(page, "Held");
    await cell(page, 0, "owner").click();
    await page.keyboard.press("ArrowDown");
    await expect(cell(page, 1, "owner")).toHaveAttribute("data-active", "");
    expect(openKey(page)).toBe(FIRST_KEY);
    await expect(editor(page, "title")).toHaveValue("Held");
  });

  test("journey 3: a title changed elsewhere shows as a conflict, and Keep mine then Save writes it", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await openFirstRow(page);
    await startPanelEdit(page);
    await page.locator("[data-change-elsewhere]").click();
    await expect(page.locator("[data-changed-elsewhere]")).toContainText(
      "changed elsewhere",
    );
    await retypeTitle(page, "Mine");
    await button(page, "save").click();
    const title = panel(page).locator('[data-panel-field="title"]');
    await expect(title.locator("[data-panel-problem=conflict]")).toContainText(
      "Changed elsewhere to Review pricing page (changed elsewhere).",
    );
    await expect(editor(page, "title")).toHaveAttribute("aria-invalid", "true");
    await title.locator('[data-edit-keep-mine="panel"]').click();
    await button(page, "save").click();
    await expect(editor(page, "title")).toHaveCount(0);
    await expect(panelValue(page, "title")).toHaveText("Mine");
    await expect(cell(page, 0, "title")).toHaveText("Mine");
  });

  for (const { name, part } of [
    { name: "List", part: "list" },
    { name: "Cards", part: "cards" },
  ]) {
    test(`journey 4: in the ${part} a row's panel edits and saves, and the row shows it`, async ({
      page,
    }) => {
      await openGrid(page, "/editing");
      await page.getByRole("radio", { name }).click();
      await expect(page).toHaveURL(new RegExp(`view-type=${part}`));
      await page.locator("[data-row-open]").first().click();
      await expect(panel(page)).toBeVisible();
      await startPanelEdit(page);
      await retypeTitle(page, "From the panel");
      await button(page, "save").click();
      await expect(editor(page, "title")).toHaveCount(0);
      await expect(
        page.locator(`[data-part=${part}] [data-open-row]`),
      ).toContainText("From the panel");
    });
  }

  test("journey 4: Edit is still offered in a grouped table's panel", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await openFirstRow(page);
    await groupButton(page).click();
    await page.locator('[data-group-entry="status"]').click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/group=status/);
    await expect(panel(page)).toBeVisible();
    await expect(button(page, "edit")).toBeVisible();
    await startPanelEdit(page);
    await retypeTitle(page, "Grouped");
    await button(page, "save").click();
    await expect(editor(page, "title")).toHaveCount(0);
    await expect(panelValue(page, "title")).toHaveText("Grouped");
  });

  test("journey 5: the grid's Edit mode hides the panel and keeps its row, and panel drafts make the grid's Edit unavailable", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await openFirstRow(page);
    await gridEdit(page).click();
    await expect(page.locator("[data-part=edit-bar]")).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    expect(openKey(page)).toBe(FIRST_KEY);
    await expect(page.locator("[data-row-open]")).toHaveCount(0);
    await cell(page, 1, "number").click();
    await expect(panel(page)).toHaveCount(0);
    await page.locator("[data-edit-cancel]").click();
    await expect(panel(page)).toBeVisible();
    expect(openKey(page)).toBe(FIRST_KEY);

    await startPanelEdit(page);
    await retypeTitle(page, "Panel draft");
    await expect(gridEdit(page)).toHaveAttribute("aria-disabled", "true");
    await expect(gridEdit(page)).toHaveAttribute(
      "title",
      "Save or cancel the row panel's changes first.",
    );
  });

  test("journey 6: at phone width Close asks first, and Discard returns to the grid on the same row", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openGrid(page, "/editing?view-type=table");
    await openFirstRow(page);
    await expect(panel(page)).toHaveAttribute("data-cover", "");
    await startPanelEdit(page);
    await retypeTitle(page, "On a phone");
    await button(page, "close").click();
    await expect(prompt(page)).toBeVisible();
    await page.locator('[data-edit-prompt="discard"]').click();
    await expect(panel(page)).toHaveCount(0);
    await expect(cell(page, 0, "title")).toHaveText("Review pricing page");
    await expect(cell(page, 0, "title")).toBeInViewport();
  });

  test("Escape in a field drops that field's typing, and Escape again asks before discarding", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await openFirstRow(page);
    await startPanelEdit(page);
    await retypeTitle(page, "Gone");
    await page.keyboard.press("Escape");
    await expect(editor(page, "title")).toHaveValue("Review pricing page");
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor(page, "title")).toHaveCount(0);
    await expect(panel(page)).toBeVisible();

    await startPanelEdit(page);
    await retypeTitle(page, "Kept");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(prompt(page)).toBeVisible();
    await page.locator('[data-edit-prompt="keep"]').click();
    await expect(editor(page, "title")).toHaveValue("Kept");
    await expect(panel(page)).toBeVisible();
  });

  test("F6 reaches the panel, Tab walks its editors, each labelled by its field, and an invalid one says why", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await openFirstRow(page);
    await cell(page, 0, "owner").click();
    await page.keyboard.press("F6");
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(button(page, "edit")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(editor(page, "title")).toBeFocused();
    await expect(page.getByRole("textbox", { name: "Title" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("textbox", { name: "Note" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Tab");
    await expect(editor(page, "title")).toHaveAttribute("aria-invalid", "true");
    await expect(editor(page, "title")).toHaveAccessibleDescription(/Required/);
    await expect(button(page, "save")).toHaveAttribute(
      "title",
      "Fix the marked field before saving.",
    );
  });
});

for (const width of [1280, 800, 375]) {
  test(`at ${width} px the editing panel's header, fields and notes are neither clipped nor overlapping`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openGrid(page, "/editing?view-type=table");
    await openFirstRow(page);
    await startPanelEdit(page);
    await retypeTitle(page, "");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Tab");
    await expect(
      panel(page).locator('[data-panel-problem="invalid"]'),
    ).toBeVisible();
    const problems = await panel(page).evaluate((aside) => {
      const found: string[] = [];
      const inside = aside.getBoundingClientRect();
      const header = aside.querySelector("[data-part=row-panel-header]");
      const controls = [
        ...(header?.querySelectorAll("button:not([hidden])") ?? []),
      ].map((el) => el.getBoundingClientRect());
      controls.forEach((box, at) => {
        if (box.left < inside.left - 1 || box.right > inside.right + 1) {
          found.push(`header control ${at} leaves the panel`);
        }
        controls.slice(at + 1).forEach((other, next) => {
          const overlaps =
            box.left < other.right - 1 &&
            other.left < box.right - 1 &&
            box.top < other.bottom - 1 &&
            other.top < box.bottom - 1;
          if (overlaps) {
            found.push(`header controls ${at} and ${at + next + 1} overlap`);
          }
        });
      });
      const texts = aside.querySelectorAll(
        ".fg-row-panel-title, [data-row-panel] bdi, [data-panel-field] dt, [data-panel-problem], .fg-row-panel-changed",
      );
      for (const el of texts) {
        if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
          found.push(`"${el.textContent}" is cut`);
        }
        const box = el.getBoundingClientRect();
        if (box.width > 0 && box.right > inside.right + 1) {
          found.push(`"${el.textContent}" leaves the panel`);
        }
      }
      return found;
    });
    expect(problems).toEqual([]);
  });
}
