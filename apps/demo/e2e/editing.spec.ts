import type { Locator, Page } from "@playwright/test";

import { countValue, expect, open, openGrid, test, total } from "./fixtures";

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
  await expect(save(page)).toHaveAttribute("data-unavailable", "");
  await expectActive(page, 0, "title");
  const conflict = page.locator("[data-part=edit-conflict]");
  await expect(conflict.locator("[data-edit-conflict-reason]")).toHaveText(
    `Changed elsewhere to ${theirs}.`,
  );
  await expect(page.locator('[data-edit-keep-mine="cell"]')).toBeVisible();
  await conflict.locator('[data-edit-keep-mine="popover"]').click();
  await expect(conflict).toHaveCount(0);
  await expectActive(page, 0, "title");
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
  await expectActive(page, 3, "title");
  await page.keyboard.press("ArrowDown");
  await expectActive(page, 4, "title");
});

test.describe("keys, mouse and marks in Edit mode", () => {
  test("undo and redo walk committed edits and select the cell they change", async ({
    page,
  }) => {
    await startEditing(page);
    await cell(page, 0, "title").click();
    await page.keyboard.type("One");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Two");
    await page.keyboard.press("Enter");
    await expectChanges(page, 2);
    await page.keyboard.press("Control+z");
    await expect(cell(page, 1, "title")).not.toHaveAttribute("data-edit");
    await expectActive(page, 1, "title");
    await page.keyboard.press("Control+z");
    await expect(cell(page, 0, "title")).toHaveText(FIRST_TITLE);
    await expectActive(page, 0, "title");
    await expectChanges(page, 0);
    await page.keyboard.press("Control+y");
    await expect(cell(page, 0, "title")).toHaveText("One");
    await page.keyboard.press("Control+Shift+z");
    await expect(cell(page, 1, "title")).toHaveText("Two");
    await expectChanges(page, 2);
  });

  test("Delete clears a cell, and a required one becomes invalid until fixed", async ({
    page,
  }) => {
    await startEditing(page);
    await cell(page, 1, "note").click();
    await page.keyboard.press("Delete");
    await expect(cell(page, 1, "note")).toHaveText("");
    await expect(cell(page, 1, "note")).toHaveAttribute("data-edit", "changed");
    await cell(page, 0, "title").click();
    await page.keyboard.press("Delete");
    const title = cell(page, 0, "title");
    await expect(title).toHaveAttribute("data-edit", "invalid");
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("[data-part=edit-reason]")).toHaveText(
      "Required",
    );
    const described = await title.getAttribute("aria-describedby");
    await expect(page.locator(`[id="${described}"]`)).toHaveText("Required");
    await expect(save(page)).toHaveAttribute("data-unavailable", "");
    await expect(page.locator("[data-edit-note=unavailable]")).toHaveText(
      "Fix the marked cell before saving.",
    );
    await page.keyboard.press("Control+s");
    await expect(editBar(page)).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(editor(page)).toHaveValue("");
    await page.keyboard.type("Fixed");
    await page.keyboard.press("Enter");
    await expect(title).toHaveAttribute("data-edit", "changed");
    await expect(save(page)).not.toHaveAttribute("data-unavailable");
  });

  test("Backspace clears the cell and starts typing", async ({ page }) => {
    await startEditing(page);
    await cell(page, 0, "title").click();
    await page.keyboard.press("Backspace");
    await expect(editor(page)).toBeFocused();
    await expect(editor(page)).toHaveValue("");
    await expect(editor(page)).toHaveAttribute("data-mode", "typing");
    await page.keyboard.type("New");
    await page.keyboard.press("Tab");
    await expect(cell(page, 0, "title")).toHaveText("New");
    await expectActive(page, 0, "note");
    await page.keyboard.press("Tab");
    await expectActive(page, 1, "title");
    await page.keyboard.press("Shift+Tab");
    await expectActive(page, 0, "note");
  });

  test("F6 moves focus to the edit bar and back, and walks the problems", async ({
    page,
  }) => {
    await startEditing(page);
    await cell(page, 2, "title").click();
    await page.keyboard.press("F6");
    await expect(save(page)).toBeFocused();
    await page.keyboard.press("F6");
    await expectActive(page, 2, "title");
    await page.keyboard.press("Delete");
    await cell(page, 0, "note").click();
    await page.keyboard.press("F6");
    await expect(page.locator("[data-edit-problems]")).toBeFocused();
    await page.keyboard.press("Enter");
    await expectActive(page, 2, "title");
  });

  test("a double click starts caret mode with the caret where it landed", async ({
    page,
  }) => {
    await startEditing(page);
    const title = cell(page, 0, "title");
    await title.dblclick({ position: { x: 14, y: 12 } });
    await expect(editor(page)).toBeFocused();
    await expect(editor(page)).toHaveValue(FIRST_TITLE);
    await expect(editor(page)).toHaveAttribute("data-mode", "caret");
    const at = await caret(editor(page));
    expect(at).not.toBeNull();
    expect(at).toBeLessThan(4);
    await expect(editor(page)).toHaveAttribute("aria-label", "Title, row 1");
  });

  test("a click elsewhere saves the edit: another cell, outside the grid, or Save", async ({
    page,
  }) => {
    await startEditing(page);
    await cell(page, 0, "title").click();
    await page.keyboard.type("First");
    await cell(page, 3, "owner").click();
    await expect(cell(page, 0, "title")).toHaveText("First");
    await expect(cell(page, 3, "owner")).toHaveAttribute("data-active", "");
    await cell(page, 1, "title").click();
    await page.keyboard.type("Second");
    await page.locator("h1").click();
    await expect(cell(page, 1, "title")).toHaveText("Second");
    await expect(cell(page, 1, "title")).toHaveAttribute("data-active", "");
    await expectChanges(page, 2);
    await cell(page, 2, "title").click();
    await page.keyboard.type("Third");
    await save(page).click();
    await expect(editBar(page)).toHaveCount(0);
    await expect(cell(page, 2, "title")).toHaveText("Third");
    await expect(cell(page, 0, "title")).toHaveText("First");
  });

  test("selecting works as in read mode and Escape never leaves Edit mode", async ({
    page,
  }) => {
    await startEditing(page);
    await cell(page, 0, "title").click();
    await page.keyboard.press("ArrowDown");
    await expectActive(page, 1, "title");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowRight");
    await expect(page.locator("[data-status=range]")).toHaveAttribute(
      "data-value",
      "1:1-2:2",
    );
    await page.keyboard.press("Escape");
    await expect(editBar(page)).toBeVisible();
    await expect(page).toHaveURL(/edit=1/);
  });

  test("the editor stays open while the grid scrolls, and typing brings it back", async ({
    page,
  }) => {
    await startEditing(page);
    await cell(page, 0, "title").click();
    await page.keyboard.type("Stay");
    await page
      .locator("[data-part=grid-scroller]")
      .evaluate((el) => el.scrollTo({ top: 3000 }));
    await expect(cell(page, 84, "title")).toBeVisible();
    await expect(editor(page)).toHaveCount(1);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("ing");
    await expect(editor(page)).toHaveValue("Staying");
    await expect(editor(page)).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(cell(page, 0, "title")).toHaveText("Staying");
  });

  test("a row whose drafts no longer match the filters is marked", async ({
    page,
  }) => {
    await openGrid(page, "/editing?f.title.contains=Review&edit=1");
    await expect(editBar(page)).toBeVisible();
    await cell(page, 0, "title").click();
    await page.keyboard.type("Other");
    await page.keyboard.press("Enter");
    await expect(cell(page, 0, "title")).toHaveAttribute("data-unmatched", "");
    await expect(cell(page, 0, "title")).toHaveAttribute(
      "title",
      "Changed, not saved yet. No longer matches the filters.",
    );
    await expect(cell(page, 1, "title")).not.toHaveAttribute("data-unmatched");
  });

  test("leaving by a link with drafts asks first, and Discard follows the link in the same page", async ({
    page,
  }) => {
    await startEditing(page);
    await cell(page, 0, "title").click();
    await page.keyboard.type("Unsaved");
    await page.keyboard.press("Enter");
    await page.getByRole("link", { name: "Back" }).click();
    await expect(prompt(page)).toContainText("You have 1 unsaved change");
    await page.keyboard.press("Escape");
    await expect(prompt(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/editing/);
    await expectChanges(page, 1);
    await page.evaluate(() => Object.assign(window, { qgSamePage: true }));
    await page.getByRole("link", { name: "Back" }).click();
    await page.locator("[data-edit-prompt=discard]").click();
    await expect(page).not.toHaveURL(/\/editing/);
    expect(await page.evaluate(() => "qgSamePage" in window)).toBe(true);
  });

  test("closing the tab with drafts gets the browser's own warning", async ({
    page,
  }) => {
    await startEditing(page);
    await cell(page, 0, "title").click();
    await page.keyboard.type("Unsaved");
    await page.keyboard.press("Enter");
    const dialog = page.waitForEvent("dialog");
    void page.close({ runBeforeUnload: true });
    const shown = await dialog;
    expect(shown.type()).toBe("beforeunload");
    await shown.dismiss();
    await expectChanges(page, 1);
  });

  test("Edit mode is available only on the grid view and follows the URL", async ({
    page,
  }) => {
    await openGrid(page, "/editing?edit=1");
    await expect(editBar(page)).toBeVisible();
    await expect(page.locator("[data-edit-start]")).toHaveCount(0);
    await page.goto("/editing?view=list&edit=1");
    await expect(page.locator("[data-part=list]")).toBeVisible();
    await expect(editBar(page)).toHaveCount(0);
    await expect(page.locator("[data-edit-start]")).toHaveCount(0);
  });

  test("read mode on the same page runs no editing and has not fetched it", async ({
    page,
  }) => {
    await openGrid(page, "/editing");
    await cell(page, 0, "title").click();
    await page.keyboard.type("x");
    await page.keyboard.press("Enter");
    await page.keyboard.press("F2");
    await page.keyboard.press("Delete");
    await expect(editor(page)).toHaveCount(0);
    await expect(cell(page, 0, "title")).toHaveText(FIRST_TITLE);
    await expect(page.locator("[data-editing]")).toHaveCount(0);
    await expect(page.locator("[data-header-lock]")).toHaveCount(0);
    await expect(page.locator("[aria-readonly]")).toHaveCount(0);
    const countScripts = () =>
      page.evaluate(
        () =>
          performance
            .getEntriesByType("resource")
            .filter((entry) => entry.name.includes(".js")).length,
      );
    const before = await countScripts();
    await page.locator("[data-edit-start]").click();
    await expect(editBar(page)).toBeVisible();
    expect(await countScripts()).toBeGreaterThan(before);
  });
});

test("entering Edit mode draws the grid once, in the commit that shows the edit bar", async ({
  page,
}) => {
  await openGrid(page, "/editing");
  await page.evaluate(() => {
    const grid = document.querySelector("[data-part=grid]");
    const commits: string[][] = [];
    Object.assign(window, { qgGrid: grid, qgCommits: commits });
    const has = (node: Node, selector: string) =>
      node instanceof Element &&
      (node.matches(selector) || node.querySelector(selector) !== null);
    new MutationObserver((records) => {
      const marks = new Set<string>();
      for (const record of records) {
        if (record.target === grid && record.attributeName === "data-editing") {
          marks.add("grid");
        }
        for (const node of record.addedNodes) {
          if (has(node, "[data-part=edit-bar]")) {
            marks.add("bar");
          }
          if (has(node, "[data-row]")) {
            marks.add("rows");
          }
        }
      }
      if (marks.size > 0) {
        commits.push([...marks].sort());
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-editing"],
    });
  });
  await page.locator("[data-edit-start]").click();
  await expect(editBar(page)).toBeVisible();
  await expect(cell(page, 0, "title")).toHaveAttribute(
    "aria-readonly",
    "false",
  );
  const result = await page.evaluate(() => {
    const held = window as unknown as {
      qgGrid: Element;
      qgCommits: string[][];
    };
    return {
      same: held.qgGrid === document.querySelector("[data-part=grid]"),
      commits: held.qgCommits,
    };
  });
  expect(result.same).toBe(true);
  expect(result.commits).toEqual([["bar", "grid", "rows"]]);
});

test("a failed fetch of the editing code keeps the read grid and the Edit button, and the next press fetches again", async ({
  page,
}) => {
  await openGrid(page, "/editing");
  const start = page.locator("[data-edit-start]");
  await page.route("**/_next/static/chunks/**", (route) => route.abort());
  await start.click();
  await expect(start).toHaveAttribute(
    "title",
    "Edit mode could not load. Press Edit to try again.",
  );
  await expect(start).toBeEnabled();
  await expect(editBar(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/edit=1/);
  await page.unroute("**/_next/static/chunks/**");
  await start.click();
  await expect(editBar(page)).toBeVisible();
  await expect(page).toHaveURL(/edit=1/);
});

test("Take theirs drops my value, from the cell's popover or the edit bar", async ({
  page,
}) => {
  await startEditing(page);
  await page.locator("[data-change-elsewhere]").click();
  const theirs = `${FIRST_TITLE} (changed elsewhere)`;
  await expect(page.locator("[data-changed-elsewhere]")).toContainText(theirs);
  await cell(page, 0, "title").click();
  await page.keyboard.type("Mine");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+s");
  await expect(cell(page, 0, "title")).toHaveAttribute("data-edit", "conflict");
  await page.keyboard.press("F6");
  await page.keyboard.press("F6");
  await expectActive(page, 0, "title");
  await page.locator('[data-edit-take-theirs="cell"]').click();
  await expect(cell(page, 0, "title")).not.toHaveAttribute("data-edit");
  await expect(cell(page, 0, "title")).toHaveText(theirs);
  await expectChanges(page, 0);
  await expect(page.locator("[data-part=edit-conflict]")).toHaveCount(0);
});

async function clipped(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluateAll((roots) => {
    const view = document.documentElement.clientWidth;
    return roots
      .flatMap((root) => [root, ...root.querySelectorAll("*")])
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          el.scrollWidth > el.clientWidth + 1 ||
          box.left < 0 ||
          box.right > view + 1
        );
      })
      .map((el) => `${el.className}: ${el.textContent}`);
  });
}

async function expectStatusWhole(page: Page) {
  const status = page.locator("[data-part=grid-status]");
  await expect(status).toContainText("120 rows");
  await expect(status).toContainText("loaded");
  expect(await clipped(page, "[data-part=grid-status]")).toEqual([]);
  expect(await clipped(page, ".editing-aside")).toEqual([]);
}

async function expectWhole(page: Page, selector: string, text: string) {
  await expect(page.locator(selector)).toContainText(text);
  expect(await clipped(page, selector)).toEqual([]);
}

for (const [name, size] of [
  ["the browser suite's width", { width: 1500, height: 900 }],
  ["800 px wide", { width: 800, height: 900 }],
  ["phone width", { width: 375, height: 812 }],
] as const) {
  test(`nothing is cut at ${name}, in read mode and in Edit mode with one change and several`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openGrid(page, "/editing");
    await expectStatusWhole(page);
    await page.locator("[data-change-elsewhere]").click();
    await expect(page.locator("[data-changed-elsewhere]")).toContainText(
      "in the source",
    );
    await expectStatusWhole(page);
    await page.locator("[data-edit-start]").click();
    await expect(editBar(page)).toBeVisible();
    await cell(page, 0, "title").click();
    await expectActive(page, 0, "title");
    await expectStatusWhole(page);
    await page.keyboard.type("One");
    await page.keyboard.press("Enter");
    await expectWhole(page, "[data-part=edit-bar]", "1 change");
    await page.keyboard.type("Two");
    await page.keyboard.press("Enter");
    await expectWhole(page, "[data-part=edit-bar]", "2 changes");
    await expectStatusWhole(page);
    await page.goBack();
    await expectWhole(page, "[data-part=edit-prompt]", "2 unsaved changes");
    await page.locator("[data-edit-prompt=keep]").click();
    await expect(prompt(page)).toHaveCount(0);
    await page.keyboard.press("Delete");
    await expectWhole(page, "[data-part=edit-bar]", "1 to fix");
  });
}

const HOME = /localhost:\d+\/$/;
const READ = /\/editing$/;
const EDITING = /\/editing\?edit=1$/;

async function draftFirstTitle(page: Page, text: string) {
  await expect(editBar(page)).toBeVisible();
  await cell(page, 0, "title").click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await expectChanges(page, 1);
}

async function arriveByLink(page: Page) {
  await open(page, "/");
  await page.locator('a[href="/editing"]').first().click();
  await expect(page).toHaveURL(READ);
  await page.locator("[data-edit-start]").click();
}

async function arriveInEditMode(page: Page) {
  await open(page, "/");
  await openGrid(page, "/editing?edit=1");
}

test("a Back out of Edit mode asks first: Keep editing stays, Discard and Save go back", async ({
  page,
}) => {
  await arriveByLink(page);
  await draftFirstTitle(page, "Held");
  await page.goBack();
  await expect(prompt(page)).toContainText("You have 1 unsaved change");
  await expect(page).toHaveURL(EDITING);
  await page.locator("[data-edit-prompt=keep]").click();
  await expect(prompt(page)).toHaveCount(0);
  await expect(page).toHaveURL(EDITING);
  await expect(cell(page, 0, "title")).toHaveText("Held");
  await cell(page, 1, "title").click();
  await page.keyboard.type("Held too");
  await page.keyboard.press("Enter");
  await expectChanges(page, 2);

  await page.goBack();
  await expect(prompt(page)).toContainText("You have 2 unsaved changes");
  await page.locator("[data-edit-prompt=discard]").click();
  await expect(page).toHaveURL(READ);
  await expect(editBar(page)).toHaveCount(0);
  await expect(cell(page, 0, "title")).toHaveText(FIRST_TITLE);

  await page.locator("[data-edit-start]").click();
  await draftFirstTitle(page, "Saved on the way out");
  await page.goBack();
  await expect(prompt(page)).toContainText("You have 1 unsaved change");
  await page.locator("[data-edit-prompt=save]").click();
  await expect(page).toHaveURL(READ);
  await expect(editBar(page)).toHaveCount(0);
  await expect(cell(page, 0, "title")).toHaveText("Saved on the way out");
  await page.goBack();
  await expect(page).toHaveURL(HOME);
});

test("a Back that would leave the page for another asks first, and all three buttons work", async ({
  page,
}) => {
  await arriveInEditMode(page);
  await draftFirstTitle(page, "Held");
  await page.goBack();
  await expect(prompt(page)).toContainText("You have 1 unsaved change");
  await expect(page).toHaveURL(EDITING);
  await page.locator("[data-edit-prompt=keep]").click();
  await expect(prompt(page)).toHaveCount(0);
  await expect(page).toHaveURL(EDITING);
  await expect(cell(page, 0, "title")).toHaveText("Held");
  await expectChanges(page, 1);

  await page.goBack();
  await page.locator("[data-edit-prompt=discard]").click();
  await expect(page).toHaveURL(HOME);
  await expect(page.locator("[data-part=grid]")).toHaveCount(0);

  await arriveInEditMode(page);
  await draftFirstTitle(page, "Saved on the way out");
  await page.goBack();
  await expect(prompt(page)).toContainText("You have 1 unsaved change");
  await page.locator("[data-edit-prompt=save]").click();
  await expect(page).toHaveURL(HOME);
});

test("with no drafts Back goes at once, and editing leaves no history entry behind", async ({
  page,
}) => {
  await arriveByLink(page);
  await draftFirstTitle(page, "Undone");
  await page.keyboard.press("Control+z");
  await expectChanges(page, 0);
  await page.goBack();
  await expect(page).toHaveURL(READ);
  await expect(editBar(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(HOME);

  await arriveByLink(page);
  await draftFirstTitle(page, "Cancelled");
  await page.locator("[data-edit-cancel]").click();
  await expect(editBar(page)).toHaveCount(0);
  await expect(page).toHaveURL(READ);
  await page.goBack();
  await expect(page).toHaveURL(EDITING);
  await expectChanges(page, 0);
  await page.goBack();
  await expect(page).toHaveURL(READ);
  await page.goBack();
  await expect(page).toHaveURL(HOME);
});
