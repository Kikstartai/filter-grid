import type { Page } from "@playwright/test";

import { expect, openGrid, test } from "./fixtures";

const ICONS = ["previous", "next", "expand", "close"] as const;
const LONG_TITLE =
  "Reconcile the quarterly supplier invoices against every warehouse delivery note before the auditors arrive";

const panel = (page: Page) => page.locator("[data-part=row-panel]");
const header = (page: Page) => page.locator("[data-part=row-panel-header]");
const button = (page: Page, name: string) =>
  page.locator(`[data-row-panel="${name}"]`);

interface Look {
  border: number;
  background: string;
  outlineStyle: string;
  outlineWidth: number;
}

function look(page: Page, name: string): Promise<Look> {
  return button(page, name).evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      border:
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderRightWidth) +
        parseFloat(style.borderBottomWidth) +
        parseFloat(style.borderLeftWidth),
      background: style.backgroundColor,
      outlineStyle: style.outlineStyle,
      outlineWidth: parseFloat(style.outlineWidth),
    };
  });
}

const CLEAR = "rgba(0, 0, 0, 0)";

async function openRow(page: Page, path: string, row: number) {
  await openGrid(page, path);
  await page.locator("[data-row-open]").nth(row).click();
  await expect(panel(page)).toBeVisible();
}

function focusedHook(page: Page): Promise<string | null> {
  return page.evaluate(
    () => document.activeElement?.getAttribute("data-row-panel") ?? null,
  );
}

async function saveLongTitle(page: Page) {
  await button(page, "edit").click();
  const editor = panel(page).locator('[data-panel-editor="title"]');
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(LONG_TITLE);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(button(page, "edit")).toBeVisible();
  await expect(page.locator(".fg-row-panel-title")).toHaveText(LONG_TITLE);
}

function headerProblems(page: Page): Promise<string[]> {
  return panel(page).evaluate((aside) => {
    const found: string[] = [];
    const inside = aside.getBoundingClientRect();
    const head = aside.querySelector("[data-part=row-panel-header]");
    const controls = [...(head?.querySelectorAll("button:not([hidden])") ?? [])]
      .map((el) => el.getBoundingClientRect())
      .filter((box) => box.width > 0);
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
    const title = head?.querySelector(".fg-row-panel-title");
    if (title) {
      const box = title.getBoundingClientRect();
      if (title.scrollWidth > title.clientWidth + 1) {
        found.push("the title is cut");
      }
      if (box.right > inside.right + 1) {
        found.push("the title leaves the panel");
      }
      for (const control of controls) {
        const overlaps =
          box.left < control.right - 1 &&
          control.left < box.right - 1 &&
          box.top < control.bottom - 1 &&
          control.top < box.bottom - 1;
        if (overlaps) {
          found.push("the title overlaps a control");
        }
      }
    }
    for (const label of head?.querySelectorAll("[data-row-panel] bdi") ?? []) {
      if (label.scrollWidth > label.clientWidth + 1 && label.clientWidth > 0) {
        found.push(`"${label.textContent}" is cut`);
      }
    }
    return found;
  });
}

test.describe("the row panel's header on /editing", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`journey 1 (${scheme}): Edit is outlined, the four icon buttons have no border or background`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openRow(page, "/editing?view-type=table", 0);
      const edit = await look(page, "edit");
      expect(edit.border).toBeGreaterThan(0);
      expect(edit.background).not.toBe(CLEAR);
      for (const name of ICONS) {
        const icon = await look(page, name);
        expect(icon.border, name).toBe(0);
        expect(icon.background, name).toBe(CLEAR);
      }
    });
  }

  test("journey 2: Tab walks Edit, previous, next, expand, close with a ring on each, and Enter on next shows the next row", async ({
    page,
  }) => {
    await openRow(page, "/editing?view-type=table", 1);
    const shown = await panel(page).getAttribute("aria-label");
    await page.locator(".fg-row-panel-title").click();
    for (const name of ["edit", ...ICONS]) {
      await page.keyboard.press("Tab");
      expect(await focusedHook(page)).toBe(name);
      const ring = await look(page, name);
      expect(ring.outlineStyle, name).not.toBe("none");
      expect(ring.outlineWidth, name).toBeGreaterThan(0);
    }
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    expect(await focusedHook(page)).toBe("next");
    await page.keyboard.press("Enter");
    await expect(panel(page)).not.toHaveAttribute("aria-label", shown ?? "");
  });

  test("journey 3: hovering an icon button shows a background, and moving away clears it", async ({
    page,
  }) => {
    await openRow(page, "/editing?view-type=table", 1);
    for (const name of ICONS) {
      await button(page, name).hover();
      await expect
        .poll(async () => (await look(page, name)).background, {
          message: name,
        })
        .not.toBe(CLEAR);
      await page.locator(".fg-row-panel-title").hover();
      await expect
        .poll(async () => (await look(page, name)).background, {
          message: name,
        })
        .toBe(CLEAR);
    }
  });

  test("journey 4: previous and next pack as a pair, a wider gap leads to expand and close, expand becomes a borderless collapse, close closes", async ({
    page,
  }) => {
    await openRow(page, "/editing?view-type=table", 1);
    const steps = header(page).locator(".fg-row-panel-steps [data-row-panel]");
    const group = header(page).locator(".fg-row-panel-window [data-row-panel]");
    await expect(steps).toHaveCount(2);
    expect(
      await steps.evaluateAll((els) => els.map((el) => el.dataset.rowPanel)),
    ).toEqual(["previous", "next"]);
    expect(
      await group.evaluateAll((els) => els.map((el) => el.dataset.rowPanel)),
    ).toEqual(["expand", "close"]);
    const box = async (name: string) =>
      (await button(page, name).boundingBox())!;
    const previous = await box("previous");
    const next = await box("next");
    const expand = await box("expand");
    const close = await box("close");
    const inSteps = next.x - (previous.x + previous.width);
    const inWindow = close.x - (expand.x + expand.width);
    const between = expand.x - (next.x + next.width);
    expect(between).toBeGreaterThan(inSteps);
    expect(between).toBeGreaterThan(inWindow);
    expect(previous.height).toBeGreaterThanOrEqual(32);

    await button(page, "expand").click();
    await expect(button(page, "collapse")).toBeVisible();
    const collapse = await look(page, "collapse");
    expect(collapse.border).toBe(0);
    await button(page, "close").click();
    await expect(panel(page)).toBeHidden();
  });

  test("journey 5: at phone width the cover panel shows Edit, previous, next and close, and a long title wraps above them", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openRow(page, "/editing?view-type=table", 0);
    await expect(button(page, "expand")).toBeHidden();
    const group = header(page).locator(
      ".fg-row-panel-window [data-row-panel]:not([hidden])",
    );
    expect(
      await group.evaluateAll((els) => els.map((el) => el.dataset.rowPanel)),
    ).toEqual(["close"]);
    for (const name of ["edit", "previous", "next", "close"]) {
      await expect(button(page, name)).toBeVisible();
    }
    await saveLongTitle(page);
    const title = (await page.locator(".fg-row-panel-title").boundingBox())!;
    const actions = (await header(page)
      .locator(".fg-row-panel-actions")
      .boundingBox())!;
    expect(title.height).toBeGreaterThan(30);
    expect(title.y + title.height).toBeLessThanOrEqual(actions.y + 1);
    expect(await headerProblems(page)).toEqual([]);
  });
});

for (const width of [1500, 800, 375]) {
  test(`at ${width} px the header with a long title, then in edit mode, is neither clipped nor overlapping`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openRow(page, "/editing?view-type=table", 1);
    await saveLongTitle(page);
    expect(await headerProblems(page)).toEqual([]);
    await button(page, "edit").click();
    await expect(button(page, "save")).toBeVisible();
    expect(await headerProblems(page)).toEqual([]);
  });
}

test("right to left: Tab walks previous, next, expand, close in order", async ({
  page,
}) => {
  await openRow(page, "/rtl", 1);
  await page.locator(".fg-row-panel-title").click();
  for (const name of ICONS) {
    await page.keyboard.press("Tab");
    expect(await focusedHook(page)).toBe(name);
  }
  const previous = (await button(page, "previous").boundingBox())!;
  const close = (await button(page, "close").boundingBox())!;
  expect(close.x).toBeLessThan(previous.x);
});
