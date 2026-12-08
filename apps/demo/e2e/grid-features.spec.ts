import { readFileSync } from "node:fs";

import type { Locator, Page } from "@playwright/test";

import {
  apiCount,
  isOrdersRead,
  center,
  closeFilter,
  expect,
  filterPanel,
  loaded,
  openGrid,
  pills,
  sortButton,
  test,
  texts,
  digits,
  expectFirstCellsFit,
  visibleHandles,
} from "./fixtures";

const NARROW = "f.status_code.in=failed&f.channel.in=phone";
const note = (page: Page) => page.locator("[data-grid-note]");
const headerSort = (page: Page, field: string) =>
  page.locator(`[data-header-sort="${field}"]`);
const cells = (page: Page, field: string) =>
  page.locator(`.qg-row .qg-cell[data-field="${field}"]`);

async function column(page: Page, field: string, n: number): Promise<string[]> {
  return (await texts(cells(page, field))).slice(0, n);
}

async function download(page: Page): Promise<string[]> {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("[data-export]").click(),
  ]);
  const path = await file.path();
  return readFileSync(path, "utf8").trimEnd().split("\r\n");
}

async function holdShift(page: Page, target: Locator) {
  await target.click({ modifiers: ["Shift"] });
}

test.describe("several sort columns", () => {
  test("a then-by follows the declared composite order", async ({ page }) => {
    await openGrid(page, "/orders");
    await headerSort(page, "item_count").click();
    await expect(page).toHaveURL(/sort=item_count\.asc$/);
    await headerSort(page, "item_count").click();
    await expect(page).toHaveURL(/sort=item_count\.desc$/);
    await holdShift(page, headerSort(page, "total"));
    await expect(page).toHaveURL(/sort=item_count\.desc(,|%2C)total\.desc/);
    await expect(headerSort(page, "item_count")).toHaveAttribute(
      "data-sort-position",
      "1",
    );
    await expect(headerSort(page, "total")).toHaveAttribute(
      "data-sort-position",
      "2",
    );
    await expect(headerSort(page, "total")).toHaveAttribute(
      "data-sorted",
      "desc",
    );
    await expect(sortButton(page)).toContainText("Sort: Items, highest first");
    await expect(sortButton(page).locator("[data-sort-more]")).toHaveText("+1");
    await sortButton(page).click();
    await expect(page.locator('[data-sort-remove="item_count"]')).toBeVisible();
    await expect(page.locator('[data-sort-remove="total"]')).toContainText(
      "Total",
    );
    await page.keyboard.press("Escape");
    await expect(loaded(page)).toHaveAttribute("data-value", "500");
    const items = (await column(page, "item_count", 20)).map(Number);
    expect(items).toEqual([...items].sort((a, b) => b - a));
  });

  test("a column the def's sorts leaves out has no sort", async ({ page }) => {
    await openGrid(page, "/orders");
    await expect(headerSort(page, "total")).toBeVisible();
    await expect(headerSort(page, "region")).toHaveCount(0);
    await expect(headerSort(page, "note")).toHaveCount(0);
  });

  test("on a client grid a further column is added, turned and removed with Shift", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=team.asc");
    const budget = headerSort(page, "budget");
    await holdShift(page, budget);
    await expect(page).toHaveURL(/sort=team\.asc(,|%2C)budget\.(asc|desc)/);
    await expect(budget).toHaveAttribute("data-sort-position", "2");
    await expect(headerSort(page, "team")).toHaveAttribute(
      "data-sort-position",
      "1",
    );
    const first = await budget.getAttribute("data-sorted");
    const turned = first === "desc" ? "asc" : "desc";
    await holdShift(page, budget);
    await expect(page).toHaveURL(
      new RegExp(`sort=team\\.asc(,|%2C)budget\\.${turned}`),
    );
    await expect(budget).toHaveAttribute("data-sorted", turned);
    await holdShift(page, budget);
    await expect(page).not.toHaveURL(/budget\.(asc|desc)/);
    await expect(budget).not.toHaveAttribute("data-sort-position");
  });

  test("a client grid sorts by any columns, each its own way", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=team.asc,budget.desc");
    await expect(headerSort(page, "budget")).toHaveAttribute(
      "data-sort-position",
      "2",
    );
    const teams = await column(page, "team", 12);
    expect(new Set(teams)).toEqual(new Set(["Billing"]));
    const budgets = (await column(page, "budget", 12)).map((text) =>
      Number(text.replace(/[^0-9.]/g, "")),
    );
    expect(budgets).toEqual([...budgets].sort((a, b) => b - a));
    await holdShift(page, headerSort(page, "budget"));
    await expect(page).toHaveURL(/sort=team\.asc$/);
    await holdShift(page, headerSort(page, "budget"));
    await expect(page).toHaveURL(/sort=team\.asc(,|%2C)budget\.asc/);
    await expect(sortButton(page)).toHaveAttribute(
      "aria-description",
      /and 1 more sort$/,
    );
    await sortButton(page).click();
    await expect(page.locator('[data-sort-remove="budget"]')).toContainText(
      "Budget",
    );
  });
});

test.describe("export", () => {
  test("on the whole table the server refuses it over the limit, and the page says why", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-export]").click();
    await expect(page.locator("[data-export-error]")).toHaveText(/10.000 rows/);
  });

  test("a small result downloads whole, in the visible columns", async ({
    page,
  }) => {
    await openGrid(page, `/orders?${NARROW}`);
    const count = await apiCount(NARROW);
    expect(count).toBeLessThan(10000);
    const lines = await download(page);
    expect(lines).toHaveLength(count + 1);
    expect(lines[0].replace(/^﻿/, "")).toMatch(
      /^"Order","Created","Status","Customer","Total","Region","Channel","Items"/,
    );
    expect(lines[0]).not.toContain("Customer account");
    expect(lines[1]).toContain(',"Failed",');
    expect(lines[1]).toContain(',"Phone",');
  });

  test("a client grid exports from memory what its filters leave", async ({
    page,
  }) => {
    await openGrid(page, "/memory?f.team.in=growth&sort=rank.asc");
    const shown = Number(await loaded(page).getAttribute("data-value"));
    const lines = await download(page);
    expect(lines).toHaveLength(shown + 1);
    expect(lines[0].replace(/^﻿/, "")).toMatch(
      /^"Task","Title","Status","Team"/,
    );
    expect(lines[1]).toContain(',"Growth",');
  });
});

test.describe("selection for bulk actions", () => {
  test("everything matching is selected as the query, from the count the page already has", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.region.in=gauteng");
    const counted: string[] = [];
    page.on("request", (request) => {
      if (isOrdersRead(request.url())) {
        counted.push(request.url());
      }
    });
    const bar = page.locator("[data-part=grid-selection]");
    await expect(bar).toBeHidden();
    await page.locator("[data-select-row]").nth(1).click();
    await expect(bar.locator("[data-selection=rows]")).toHaveText("1 selected");
    await expect(page.locator("[data-select-matching]")).toHaveCount(0);
    await page.locator("[data-select-all]").click();
    await expect(bar.locator("[data-selection=rows]")).toHaveText(
      "500 selected",
    );
    await expect(page.locator("[data-bulk-action]")).toHaveAttribute(
      "data-selection-type",
      "rows",
    );
    await page.locator("[data-select-matching]").click();
    const matching = bar.locator("[data-selection=matching]");
    await expect(matching).toContainText(
      /All [\d\s.,]+ rows that match are selected/,
    );
    expect(digits((await matching.textContent()) ?? "")).toBe(
      await apiCount("f.region.in=gauteng"),
    );
    await expect(page.locator("[data-bulk-action]")).toHaveAttribute(
      "data-selection-type",
      "matching",
    );
    await page.locator("[data-bulk-action]").click();
    await expect(note(page)).toHaveText(
      'Bulk action on every row matching "f.region.in=gauteng"',
    );
    await expect(bar).toBeHidden();
    await expect(page.locator("[data-status=selected]")).toHaveAttribute(
      "data-value",
      "0",
    );
    expect(counted).toEqual([]);
  });

  test("deselecting one row leaves everything-matching for the rows by id", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-select-all]").click();
    await page.locator("[data-select-matching]").click();
    await expect(page.locator("[data-selection=matching]")).toBeVisible();
    await page.locator("[data-select-row]").nth(2).click();
    await expect(page.locator("[data-selection=rows]")).toHaveText(
      "499 selected",
    );
    await expect(page.locator("[data-bulk-action]")).toHaveAttribute(
      "data-selection-type",
      "rows",
    );
    await page.locator("[data-selection-clear]").click();
    await expect(page.locator("[data-part=grid-selection]")).toBeHidden();
  });

  test("a selection does not outlive the rows it was made on", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    await page.locator("[data-select-row]").nth(1).click();
    await page.locator("[data-select-row]").nth(2).click();
    const selection = page.locator("[data-bulk-action]");
    await expect(selection).toHaveAttribute("data-selection-type", "rows");
    await page.locator("[data-header-sort=budget]").click();
    await expect(page).toHaveURL(/sort=budget/);
    await expect(selection).toHaveAttribute("data-selection-type", "none");
    await page.locator("[data-select-row]").nth(1).click();
    await expect(selection).toHaveAttribute("data-selection-type", "rows");
    await page.goto("/memory?group=team");
    await expect(page.locator("[data-group-toggle]").first()).toBeVisible();
    await expect(selection).toHaveAttribute("data-selection-type", "none");
  });

  test("a client grid selects its rows by id", async ({ page }) => {
    await openGrid(page, "/memory");
    await page.locator("[data-select-all]").click();
    await expect(page.locator("[data-selection=rows]")).toHaveText(
      "400 selected",
    );
    await expect(page.locator("[data-select-matching]")).toHaveCount(0);
    await page.locator("[data-bulk-action]").click();
    await expect(note(page)).toHaveText("Bulk action on 400 rows by id");
  });
});

test.describe("row open and row actions", () => {
  test("a click on the row's link and Enter on any of its cells open it", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=number.asc");
    await page.locator("[data-row-open]").first().click();
    await expect(note(page)).toHaveText(/^Opened /);
    const opened = await note(page).textContent();
    await page.locator('[data-row="2"] [data-field="team"]').click();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("[data-status=active]")).toHaveAttribute(
      "data-value",
      /^3:/,
    );
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(note(page)).not.toHaveText(opened ?? "");
    await expect(note(page)).toHaveText(/^Opened /);
    await expect(page.locator("[data-status=active]")).toHaveAttribute(
      "data-value",
      /^2:/,
    );
  });

  test("the actions menu opens from its button, runs an item and gives focus back", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=number.asc");
    const trigger = page.locator("[data-row-actions]").first();
    await trigger.focus();
    await page.keyboard.press("Enter");
    const menu = page.locator("[data-part=row-actions-menu]");
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute("role", "menu");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(note(page)).toHaveText(/^duplicate: /);
    await expect(menu).toBeHidden();
    await trigger.click();
    await menu.getByText("Open").click();
    await expect(note(page)).toHaveText(/^open: /);
    await trigger.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("the menu key on a cell opens that row's actions", async ({ page }) => {
    await openGrid(page, "/orders");
    await page.locator('[data-row="1"] [data-field="customer_name"]').click();
    await page.keyboard.press("Shift+F10");
    const menu = page.locator("[data-part=row-actions-menu]");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Enter");
    const order = await page
      .locator('[data-row="1"] [data-field="order_number"]')
      .textContent();
    await expect(note(page)).toHaveText(`open: ${order}`);
    await page.locator("[data-row-open]").nth(3).click();
    await expect(page.locator("[data-part=row-panel]")).toHaveAttribute(
      "aria-label",
      /^\d+$/,
    );
  });
});

test.describe("header menu, row context menu, cell tooltips and add filter", () => {
  const headerMenu = (page: Page, field: string) =>
    page.locator(`[data-header-menu="${field}"]`);
  const menu = (page: Page) => page.locator("[data-part=header-menu]");
  const item = (page: Page, action: string) =>
    menu(page).locator(`[data-header-menu-item="${action}"]`);

  test("a header's controls show on hover, and its menu sorts, pins, hides and filters", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const header = page.locator('[data-header="total"]');
    await page.mouse.move(0, 0);
    await expect(headerMenu(page, "total")).toHaveCSS("opacity", "0");
    await header.hover();
    await expect(headerMenu(page, "total")).toHaveCSS("opacity", "1");
    await headerMenu(page, "total").click();
    await item(page, "sort-desc").click();
    await expect(page).toHaveURL(/sort=total\.desc/);
    await expect(headerSort(page, "total")).toHaveAttribute(
      "data-sorted",
      "desc",
    );
    await headerMenu(page, "customer_name").click();
    await expect(item(page, "sort-asc")).toHaveCount(0);
    await expect(item(page, "pin")).toBeVisible();
    await item(page, "filter").click();
    await expect(page.locator("[data-part=header-filter]")).toBeVisible();
    await page.keyboard.press("Escape");
    await headerMenu(page, "total").click();
    await item(page, "pin").click();
    await expect(header).toHaveAttribute("data-pinned", "");
    await headerMenu(page, "region").click();
    await item(page, "hide").click();
    await expect(page.locator('[data-header="region"]')).toHaveCount(0);
  });

  test("a right click on a row opens its actions at the pointer", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const cell = page.locator('[data-row="2"] [data-field="region"]');
    const box = await center(cell);
    await cell.click({ button: "right" });
    const actions = page.locator("[data-part=row-actions-menu]");
    await expect(actions).toBeVisible();
    const near = await actions.boundingBox();
    const edges = [near?.x ?? 0, (near?.x ?? 0) + (near?.width ?? 0)];
    expect(
      Math.min(...edges.map((edge) => Math.abs(edge - box.x))),
    ).toBeLessThan(8);
    await page.keyboard.press("Enter");
    const order = await page
      .locator('[data-row="2"] [data-field="order_number"]')
      .textContent();
    await expect(note(page)).toHaveText(`open: ${order}`);
  });

  test("a cut-off cell shows its full value on hover and on focus", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const handle = page.locator('[data-resize="note"]');
    await handle.focus();
    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press("ArrowLeft");
    }
    const tooltip = page.locator("[data-part=cell-tooltip]");
    const names = page.locator('.qg-row [data-field="note"]');
    const index = await names.evaluateAll((all) =>
      all.findIndex((el) =>
        [el, ...el.querySelectorAll("*")].some(
          (inner) => inner.scrollWidth > inner.clientWidth + 1,
        ),
      ),
    );
    expect(index).toBeGreaterThanOrEqual(0);
    const cut = names.nth(index);
    const full = (await cut.textContent())?.trim() ?? "";
    await cut.hover();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText(full);
    await page.locator('[data-row="0"] [data-field="channel"]').hover();
    await expect(tooltip).toBeHidden();
    const row = await cut.locator("xpath=..").getAttribute("data-row");
    await page.locator(`[data-row="${row}"] [data-field="updated_at"]`).click();
    await expect(tooltip).toBeHidden();
    await page.keyboard.press("ArrowLeft");
    await expect(cut).toBeFocused();
    await expect(tooltip).toHaveText(full);
  });

  test("Add filter shows a parked filter, and its ✕ hides it and clears its filter", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.status_code.in=paid");
    const trigger = pills(page).locator("[data-part=add-filter-trigger]");
    const pill = (field: string) =>
      pills(page).locator(`[data-pill="${field}"]`);
    await expect(pill("status_code")).toBeVisible();
    await expect(pill("item_count")).toHaveCount(0);
    await trigger.click();
    await page.locator('[data-add-filter="item_count"]').click();
    await expect(pill("item_count")).toBeVisible();
    await expect(page.locator("[data-part=add-filter-menu]")).toBeHidden();
    await filterPanel(page).locator('[data-filter="item_count.min"]').click();
    await page.keyboard.type("5");
    await expect(page).toHaveURL(/f\.item_count\.between=5\.\./);
    await closeFilter(page);
    await pills(page).locator('[data-pill-remove="item_count"]').click();
    await expect(page).not.toHaveURL(/f\.item_count/);
    await expect(pill("item_count")).toHaveCount(0);
    await pills(page).locator('[data-pill-remove="status_code"]').click();
    await expect(page).not.toHaveURL(/f\.status_code/);
    await expect(pill("status_code")).toHaveText("Status");
  });
});

test.describe("row reorder", () => {
  const handles = (page: Page) => page.locator("[data-reorder-handle]");
  const numbers = async (page: Page, n: number) =>
    (await texts(page.locator(".qg-row [data-row-number]"))).slice(0, n);

  async function drag(page: Page, from: number, to: number): Promise<void> {
    const start = await center(handles(page).nth(from));
    const end = await center(handles(page).nth(to));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + 8, { steps: 2 });
    await page.mouse.move(end.x, end.y + 6, { steps: 10 });
    await page.mouse.up();
  }

  test("under another sort the handle switches to manual order, keeps the row in view, then drags", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    const handle = handles(page).nth(2);
    await expect(handle).not.toHaveAttribute("aria-disabled");
    await expect(handle).toHaveAttribute(
      "aria-label",
      "Switch to manual order",
    );
    const id = await handle.getAttribute("data-reorder-handle");
    await handle.click();
    await expect(page).toHaveURL(/sort=rank\.asc/);
    const switched = page.locator(`[data-reorder-handle="${id}"]`);
    await expect(switched).toBeFocused();
    await expect(switched).toBeInViewport();
    await expect(switched).toHaveAttribute("data-reorder-mode", "ready");
    await page.locator(".qg-grid-scroller").evaluate((el) => el.scrollTo(0, 0));
    await expect.poll(() => numbers(page, 4)).toEqual(["1", "2", "3", "4"]);
    await expect(handles(page).nth(2)).toBeInViewport();
    const before = await column(page, "number", 4);
    await drag(page, 0, 2);
    await expect
      .poll(() => column(page, "number", 4))
      .toEqual([before[1], before[2], before[0], before[3]]);
    expect(await numbers(page, 4)).toEqual(["1", "2", "3", "4"]);
  });

  test("the handle sits at the start of the first cell, and with focus in one row and the pointer over another only the hovered row's shows", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=rank.asc");
    await expect(page.locator(".qg-reorder-cell")).toHaveCount(0);
    await expect(page.locator("[data-reorder-header]")).toHaveCount(0);
    const firstCell = page
      .locator(".qg-row")
      .first()
      .locator(".qg-cell[data-col='0']");
    await expect(firstCell.locator("[data-reorder-handle]")).toHaveCount(1);
    await page.locator(".qg-row[data-row='1'] .qg-cell[data-col='2']").click();
    const hovered = await center(
      page.locator(".qg-row[data-row='3'] .qg-cell[data-col='3']"),
    );
    await page.mouse.move(hovered.x, hovered.y);
    await expect
      .poll(() => visibleHandles(page))
      .toEqual([{ row: "3", col: "0", moving: false }]);
  });

  test("while a row is dragged only its handle shows, and Escape puts it back", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=rank.asc");
    const before = await column(page, "number", 4);
    const start = await center(handles(page).nth(0));
    const end = await center(handles(page).nth(3));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + 8, { steps: 2 });
    await page.mouse.move(end.x, end.y, { steps: 12 });
    await expect
      .poll(async () => (await visibleHandles(page)).map((seen) => seen.moving))
      .toEqual([true]);
    await expect(
      page.locator("[data-reorder-handle][data-moving]"),
    ).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(
      page.locator("[data-reorder-handle][data-moving]"),
    ).toHaveCount(0);
    expect(await column(page, "number", 4)).toEqual(before);
  });

  test("pressing the handle is only a drag: no range and no cell focus", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=rank.asc");
    const range = page.locator("[data-status=range]");
    const active = page.locator("[data-status=active]");
    const grip = await center(handles(page).nth(1));
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(range).toHaveAttribute("data-value", "none");
    await expect(active).toHaveAttribute("data-value", "none");
    const before = await column(page, "number", 4);
    await drag(page, 0, 2);
    await expect
      .poll(() => column(page, "number", 4))
      .toEqual([before[1], before[2], before[0], before[3]]);
    await expect(range).toHaveAttribute("data-value", "none");
  });

  for (const width of [1500, 800]) {
    test(`at ${width} px the first cell holds its handle and its value without clipping`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openGrid(page, "/memory?sort=rank.asc");
      await expectFirstCellsFit(page);
    });
  }

  test("a grouped list has no handles", async ({ page }) => {
    await openGrid(page, "/memory?sort=rank.asc&group=team");
    await expect(handles(page)).toHaveCount(0);
    await expect(page.locator("[data-part=grid]")).toBeVisible();
  });

  test("the keyboard picks a row up, moves it and drops it, and the order is saved", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=rank.asc");
    const before = await column(page, "number", 4);
    await expect(handles(page).first()).not.toHaveAttribute("aria-disabled");
    await page.locator(".qg-row[data-row='0'] .qg-cell[data-col='2']").click();
    await page.keyboard.press("Shift+Tab");
    await expect(handles(page).first()).toBeFocused();
    await page.keyboard.press("Space");
    await expect(handles(page).nth(0)).toHaveAttribute("data-moving", "");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await expect
      .poll(() => column(page, "number", 4))
      .toEqual([before[1], before[2], before[0], before[3]]);
    expect(await numbers(page, 4)).toEqual(["1", "2", "3", "4"]);
    await expect(handles(page).nth(2)).toBeFocused();
    const active = page.locator("[data-status=active]");
    const was = await active.getAttribute("data-value");
    await page.keyboard.press("ArrowDown");
    await expect(handles(page).nth(2)).toBeFocused();
    await expect(active).toHaveAttribute("data-value", was ?? "none");
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Escape");
    expect(await column(page, "number", 4)).toEqual([
      before[1],
      before[2],
      before[0],
      before[3],
    ]);
    await page.locator("[data-header-sort=number]").click();
    await expect(page).toHaveURL(/sort=number\.desc|sort=number\.asc/);
    await handles(page).first().press("Enter");
    await expect(page).toHaveURL(/sort=rank\.asc/);
    await page.locator(".qg-grid-scroller").evaluate((el) => el.scrollTo(0, 0));
    await expect
      .poll(() => column(page, "number", 3))
      .toEqual([before[1], before[2], before[0]]);
  });

  test("a row is dragged by its handle to a new place under a filter", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=rank.asc&f.team.in=growth");
    const before = await column(page, "number", 4);
    await drag(page, 0, 2);
    await expect
      .poll(() => column(page, "number", 4))
      .toEqual([before[1], before[2], before[0], before[3]]);
    expect(await numbers(page, 4)).toEqual(["1", "2", "3", "4"]);
  });
});

test.describe("row numbers", () => {
  test("the # column counts the rows in view under any sort and counts on as pages load", async ({
    page,
  }) => {
    await openGrid(page, "/memory?sort=budget.desc&f.team.in=growth");
    const numbers = page.locator(".qg-row [data-row-number]");
    expect((await texts(numbers)).slice(0, 3)).toEqual(["1", "2", "3"]);
    await expect(page.locator("[data-row-number-header]")).toHaveText("#");
  });
});

test.describe("ready-made cells", () => {
  test("a badge field and a list field render through the package's cells", async ({
    page,
  }) => {
    await openGrid(page, "/memory?f.priority.in=high&f.labels.in=bug");
    const badge = cells(page, "priority").first().locator(".qg-badge");
    await expect(badge).toHaveAttribute("data-tone", "danger");
    await expect(badge).toHaveText("High");
    const list = cells(page, "labels").first().locator(".qg-list-cell");
    await expect(list.locator(".qg-list-item").first()).toBeVisible();
    await expect(list).toContainText("Bug");
  });
});

test.describe("the memory grid", () => {
  test("the labels facet filters by a label and counts none", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    const labels = page.locator('[data-part=facet-panel][aria-label="Labels"]');
    await expect(labels.locator("[data-facet-count]").first()).toHaveText("");
    await expect(labels).toContainText(
      "This grid does not count these values.",
    );
    await labels.locator('[data-facet="bug"]').click();
    await expect(page).toHaveURL(/f\.labels\.in=bug/);
    await expect(labels.locator('[data-facet="bug"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("?edit on a grid with no editable fields opens no Edit mode", async ({
    page,
  }) => {
    await openGrid(page, "/memory?edit=1");
    await expect(page).not.toHaveURL(/edit=1/);
    await expect(page.locator("[data-part=edit-bar]")).toHaveCount(0);
    await expect(page.locator("[data-edit-start]")).toHaveCount(0);
  });

  test("picked rows are counted by the selection bar and clear together", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    const selection = page.locator("[data-part=grid-selection]");
    for (const n of [0, 1, 2, 3]) {
      await page.locator("[data-select-row]").nth(n).click();
    }
    await expect(selection.locator("[data-selection=rows]")).toHaveText(
      "4 selected",
    );
    await page.locator("[data-select-all]").click();
    await page.locator("[data-select-all]").click();
    await expect(selection).toBeHidden();
  });
});
