import type { Page } from "@playwright/test";

import {
  apiGroups,
  bar,
  expect,
  loaded,
  openGrid,
  pick,
  scroller,
  test,
  texts,
} from "./fixtures";
import { ORDERS_ROWS_PATH } from "./grid-oracle";

const group = (page: Page, value: string) =>
  page.locator(`[data-group='${value}']`);
const toggle = (page: Page, value: string) =>
  page.locator(`[data-group-toggle='${value}']`);
const groupCount = (page: Page, value: string) =>
  page.locator(`[data-group-count='${value}']`);
const dataRows = (page: Page) => page.locator("[data-row-id]");

async function groupBy(page: Page, field: string) {
  await bar(page).locator("[data-filter=group]").click();
  await page.locator(`[data-option="${field}"]`).click();
  await expect(page).toHaveURL(new RegExp(`group=${field}`));
}

async function scrollToEnd(page: Page) {
  await scroller(page).evaluate((element) =>
    element.scrollTo({ top: element.scrollHeight }),
  );
}

async function cells(page: Page, field: string): Promise<string[]> {
  return texts(page.locator(`.qg-cell[data-field=${field}]`));
}

async function countOf(page: Page, value: string): Promise<number> {
  const text = await groupCount(page, value).textContent();
  return Number(text?.replace(/\D/g, ""));
}

test.describe("grouping on the orders grid", () => {
  test("it runs live: each status header counts its orders and opens its rows", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const trigger = bar(page).locator("[data-filter=group]");
    await expect(trigger).not.toHaveAttribute("aria-disabled", "true");
    await expect(
      bar(page).locator('[data-field="group"][data-unavailable]'),
    ).toHaveCount(0);
    await groupBy(page, "status_code");
    await expect(page.locator("[data-group]")).toHaveCount(7);
    await expect(dataRows(page)).toHaveCount(0);
    const groups = await apiGroups("group=status_code");
    const paid = groups.find((item) => item.value === "paid");
    expect(paid?.count).toBeGreaterThan(0);
    expect(await countOf(page, "paid")).toBe(paid?.count);
    await toggle(page, "paid").click();
    await expect(toggle(page, "paid")).toHaveAttribute("aria-expanded", "true");
    await expect(dataRows(page).first()).toBeVisible();
    expect(new Set(await cells(page, "status_code"))).toEqual(
      new Set(["Paid"]),
    );
  });

  test("a typed URL with two levels nests region under status, the children read only when a parent opens", async ({
    page,
  }) => {
    const groupReads: string[] = [];
    page.on("request", (request) => {
      const url = decodeURIComponent(request.url());
      if (
        url.includes(ORDERS_ROWS_PATH) &&
        url.includes("count()") &&
        url.includes("limit=")
      ) {
        groupReads.push(url);
      }
    });
    await openGrid(page, "/orders?group=status_code,region");
    await expect(page.locator('[data-group][data-depth="0"]')).toHaveCount(7);
    await expect(page.locator('[data-group][data-depth="1"]')).toHaveCount(0);
    expect(groupReads.some((url) => url.includes("value:region"))).toBe(false);
    await toggle(page, '["paid"]').click();
    await expect
      .poll(() => page.locator('[data-group][data-depth="1"]').count())
      .toBeGreaterThan(1);
    expect(
      groupReads.filter((url) => url.includes("value:region")),
    ).toHaveLength(1);
    const groups = await apiGroups("group=region&f.status_code.in=paid");
    const leaf = '["paid","gauteng"]';
    expect(await countOf(page, leaf)).toBe(
      groups.find((item) => item.value === "gauteng")?.count,
    );
    await toggle(page, leaf).click();
    await expect(dataRows(page).first()).toBeVisible();
    expect(new Set(await cells(page, "status_code"))).toEqual(
      new Set(["Paid"]),
    );
    expect(new Set(await cells(page, "region"))).toEqual(new Set(["Gauteng"]));
  });

  test("an empty value is its own group", async ({ page }) => {
    await openGrid(page, "/orders?group=assignee");
    await expect(group(page, "_empty")).toContainText("(blank)");
    await toggle(page, "_empty").click();
    await expect(dataRows(page).first()).toBeVisible();
    expect(new Set(await cells(page, "assignee"))).toEqual(new Set([""]));
  });
});

test.describe("grouping in the in-memory grid", () => {
  test("the headers count and sum each group and a collapsed group loads no rows", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    await groupBy(page, "status");
    await expect(page.locator("[data-group]")).toHaveCount(4);
    expect(
      await page
        .locator("[data-group]")
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-group")),
        ),
    ).toEqual(["todo", "doing", "review", "done"]);
    await expect(group(page, "done")).toContainText("Budget sum");
    await expect(dataRows(page)).toHaveCount(0);
    await expect(page.locator('[data-chip="group"]')).toHaveText(
      /Group: Status/,
    );
    const done = await countOf(page, "done");
    expect(done).toBeGreaterThan(50);

    await toggle(page, "done").click();
    await expect(toggle(page, "done")).toHaveAttribute("aria-expanded", "true");
    await expect(loaded(page)).toHaveAttribute("data-value", "50");
    expect(new Set(await cells(page, "status"))).toEqual(new Set(["Done"]));

    await scrollToEnd(page);
    await page.locator('[data-group-more="done"]').click();
    await expect(loaded(page)).toHaveAttribute(
      "data-value",
      String(Math.min(done, 100)),
    );

    await scroller(page).evaluate((element) => element.scrollTo({ top: 0 }));
    await toggle(page, "done").click();
    await expect(dataRows(page)).toHaveCount(0);

    await page.locator('[data-chip-remove="group"]').click();
    await expect(page).not.toHaveURL(/group=/);
    await expect(page.locator("[data-group]")).toHaveCount(0);
    await expect(loaded(page)).toHaveAttribute("data-value", /\d+/);
  });

  test("the group headers answer the keyboard", async ({ page }) => {
    await openGrid(page, "/memory?group=status");
    await toggle(page, "done").click();
    await expect(toggle(page, "done")).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Enter");
    await expect(toggle(page, "done")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await page.keyboard.press("Space");
    await expect(toggle(page, "done")).toHaveAttribute("aria-expanded", "true");
    await expect(loaded(page)).toHaveAttribute("data-value", "50");
  });

  test("a listed group field groups, with counts that add up and rows per group", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    await groupBy(page, "team");
    await expect(page.locator("[data-group]")).toHaveCount(4);
    const counts = await page
      .locator("[data-group-count]")
      .evaluateAll((items) =>
        items.map((item) => Number(item.textContent?.replace(/\D/g, ""))),
      );
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(400);
    await toggle(page, "billing").click();
    await expect(loaded(page)).toHaveAttribute("data-value", "50");
    expect(new Set(await cells(page, "team"))).toEqual(new Set(["Billing"]));
    await pick(page, "status", "todo");
    await expect(page).toHaveURL(/group=team/);
    await expect(toggle(page, "billing")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});

test.describe("grouping under right to left", () => {
  test("the headers render and the collapsed chevron mirrors", async ({
    page,
  }) => {
    await openGrid(page, "/rtl?group=status_code");
    await expect(page.locator("[data-group]").first()).toBeVisible();
    const key = await page
      .locator("[data-group-toggle]")
      .first()
      .getAttribute("data-group-toggle");
    const chevron = toggle(page, key!).locator(".qg-group-chevron");
    expect(
      await chevron.evaluate((element) => getComputedStyle(element).transform),
    ).toBe("matrix(-1, 0, 0, 1, 0, 0)");
    const [cellBox, gridBox] = await Promise.all([
      toggle(page, key!).boundingBox(),
      scroller(page).boundingBox(),
    ]);
    expect(cellBox!.x + cellBox!.width).toBeGreaterThan(
      gridBox!.x + gridBox!.width / 2,
    );
    await toggle(page, key!).click();
    await expect(loaded(page)).toHaveAttribute("data-value", /\d+/);
    await expect(dataRows(page).first()).toBeVisible();
  });
});

test.describe("two group levels", () => {
  const parentKey = '["done"]';
  const leafKey = '["done","growth"]';

  test("status then team nests headers with averages, and a leaf loads its own rows", async ({
    page,
  }) => {
    await openGrid(page, "/memory?group=status");
    await expect(page.locator("[data-group]")).toHaveCount(4);
    await bar(page).locator("[data-filter=subgroup]").click();
    await page.locator('[data-option="team"]').click();
    await expect(page).toHaveURL(/group=status(%2C|,)team/);
    await expect(page.locator('[data-chip="subgroup"]')).toHaveText(
      /Then group: Team/,
    );
    await expect(page.locator('[data-group][data-depth="0"]')).toHaveCount(4);
    await expect(page.locator('[data-group][data-depth="1"]')).toHaveCount(0);
    await expect(group(page, parentKey)).toContainText("Budget average");

    await toggle(page, parentKey).click();
    await expect(page.locator('[data-group][data-depth="1"]')).toHaveCount(4);
    await expect(dataRows(page)).toHaveCount(0);
    const children = await page
      .locator('[data-group][data-depth="1"] [data-group-count]')
      .evaluateAll((items) =>
        items.map((item) => Number(item.textContent?.replace(/\D/g, ""))),
      );
    expect(children.reduce((sum, count) => sum + count, 0)).toBe(
      await countOf(page, parentKey),
    );
    await expect(group(page, leafKey)).toContainText("Budget average");

    await toggle(page, leafKey).click();
    await expect(dataRows(page).first()).toBeVisible();
    expect(new Set(await cells(page, "status"))).toEqual(new Set(["Done"]));
    expect(new Set(await cells(page, "team"))).toEqual(new Set(["Growth"]));

    await toggle(page, parentKey).click();
    await expect(dataRows(page)).toHaveCount(0);
    await expect(page.locator('[data-group][data-depth="1"]')).toHaveCount(0);
    await toggle(page, parentKey).click();
    await expect(dataRows(page).first()).toBeVisible();

    await page.locator('[data-chip-remove="subgroup"]').click();
    await expect(page).toHaveURL(/group=status(&|$)/);
    await expect(page.locator('[data-group][data-depth="1"]')).toHaveCount(0);
  });

  test("the totals footer shows an average beside each sum", async ({
    page,
  }) => {
    await openGrid(page, "/memory?f.team.in=growth");
    const average = page.locator(
      '[data-part="grid-totals"] [data-total-field="budget"] [data-total-average]',
    );
    await expect(average).toHaveText(/^avg /);
    await expect(average).toHaveAttribute("title", "Budget average");
  });
});
