import type { Page } from "@playwright/test";

import {
  apiGroups,
  expect,
  groupButton,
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

async function chooseGroup(page: Page, entry: string) {
  await groupButton(page).click();
  await page.locator(entry).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-part=group-menu]")).toHaveCount(0);
}

async function groupBy(page: Page, field: string) {
  await chooseGroup(page, `[data-group-entry="${field}"]`);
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
    await expect(groupButton(page)).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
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
    await expect(
      group(page, "done").locator('[data-total-field="budget"]'),
    ).toHaveText(/^\$[\d,]+\.\d\d$/);
    await expect(dataRows(page)).toHaveCount(0);
    await expect(groupButton(page)).toHaveText("Group: Status");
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

    await chooseGroup(page, '[data-group-entry=""]');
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

  test("status then team nests headers with their sums, and a leaf loads its own rows", async ({
    page,
  }) => {
    await openGrid(page, "/memory?group=status");
    await expect(page.locator("[data-group]")).toHaveCount(4);
    await chooseGroup(
      page,
      '[data-group-level="1"][data-subgroup-entry="team"]',
    );
    await expect(page).toHaveURL(/group=status(%2C|,)team/);
    await expect(groupButton(page)).toHaveText("Group: Status › Team");
    await expect(page.locator('[data-group][data-depth="0"]')).toHaveCount(4);
    await expect(page.locator('[data-group][data-depth="1"]')).toHaveCount(0);
    await expect(
      group(page, parentKey).locator('[data-total-field="budget"]'),
    ).toHaveText(/\d/);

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
    await expect(
      group(page, leafKey).locator('[data-total-field="budget"]'),
    ).toHaveText(/\d/);

    await toggle(page, leafKey).click();
    await expect(dataRows(page).first()).toBeVisible();
    expect(new Set(await cells(page, "status"))).toEqual(new Set(["Done"]));
    expect(new Set(await cells(page, "team"))).toEqual(new Set(["Growth"]));

    await toggle(page, parentKey).click();
    await expect(dataRows(page)).toHaveCount(0);
    await expect(page.locator('[data-group][data-depth="1"]')).toHaveCount(0);
    await toggle(page, parentKey).click();
    await expect(dataRows(page).first()).toBeVisible();

    await chooseGroup(page, '[data-group-level="1"][data-subgroup-entry=""]');
    await expect(page).toHaveURL(/group=status(&|$)/);
    await expect(page.locator('[data-group][data-depth="1"]')).toHaveCount(0);
  });

  test("group rows and the totals footer show the sum only, never an average", async ({
    page,
  }) => {
    await openGrid(page, "/memory?group=status");
    await expect(page.locator("[data-group]")).toHaveCount(4);
    await expect(
      page.locator('[data-part="grid-totals"] [data-total-field="budget"]'),
    ).toHaveText(/\d/);
    const text = await page.locator("[data-part=grid-scroller]").innerText();
    expect(text).not.toMatch(/\bavg\b|average/i);
  });
});

test.describe("three group levels on the orders grid", () => {
  test("Status › Channel › Region expands one groups request per level down to a leaf, which loads its rows", async ({
    page,
  }) => {
    const groupReads: string[] = [];
    const rowReads: string[] = [];
    page.on("request", (request) => {
      const url = decodeURIComponent(request.url());
      if (!url.includes(ORDERS_ROWS_PATH)) {
        return;
      }
      if (url.includes("count()") && url.includes("limit=")) {
        groupReads.push(url);
      } else if (!url.includes("count()")) {
        rowReads.push(url);
      }
    });
    await openGrid(page, "/orders");
    await groupBy(page, "status_code");
    await chooseGroup(
      page,
      '[data-group-level="1"][data-subgroup-entry="channel"]',
    );
    await chooseGroup(
      page,
      '[data-group-level="2"][data-subgroup-entry="region"]',
    );
    await expect(page).toHaveURL(
      /group=status_code(%2C|,)channel(%2C|,)region/,
    );
    await expect(groupButton(page)).toHaveText(
      "Group: Status › Channel › Region",
    );
    await expect(page.locator('[data-group][data-depth="0"]')).toHaveCount(7);
    await page.waitForLoadState("networkidle");

    const before = groupReads.length;
    await toggle(page, '["paid"]').click();
    await expect
      .poll(() => page.locator('[data-group][data-depth="1"]').count())
      .toBeGreaterThan(0);
    await page.waitForLoadState("networkidle");
    expect(groupReads.length - before).toBe(1);

    const channel = await page
      .locator('[data-group][data-depth="1"]')
      .first()
      .getAttribute("data-group");
    const middle = groupReads.length;
    await toggle(page, channel ?? "").click();
    await expect
      .poll(() => page.locator('[data-group][data-depth="2"]').count())
      .toBeGreaterThan(0);
    await page.waitForLoadState("networkidle");
    expect(groupReads.length - middle).toBe(1);
    expect(groupReads.at(-1)).toContain("region");

    const leaf = page.locator('[data-group][data-depth="2"]').first();
    const leafKey = await leaf.getAttribute("data-group");
    const leafCount = await countOf(page, leafKey ?? "");
    const deep = groupReads.length;
    const rowsBefore = rowReads.length;
    await toggle(page, leafKey ?? "").click();
    await expect(dataRows(page).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(groupReads.length - deep).toBe(0);
    expect(rowReads.length - rowsBefore).toBe(1);
    expect(new Set(await cells(page, "status_code"))).toEqual(
      new Set(["Paid"]),
    );
    expect(await dataRows(page).count()).toBeLessThanOrEqual(leafCount);
  });

  test("scrolled to the far end, the Group column stays in view and its toggle still opens the group", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await openGrid(page, "/orders?layout=table&group=status_code");
    await expect(toggle(page, "paid")).toBeVisible();
    await scroller(page).evaluate((element) =>
      element.scrollTo({ left: element.scrollWidth }),
    );
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);
    const frame = await scroller(page).boundingBox();
    const box = await toggle(page, "paid").boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(frame?.x ?? 0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
      (frame?.x ?? 0) + (frame?.width ?? 0),
    );
    await toggle(page, "paid").click();
    await expect(group(page, "paid")).toHaveAttribute("data-expanded", "");
  });

  for (const width of [1280, 800, 375]) {
    test(`at ${width}px a group row's Total sits under the Total header and no header, sum or group label is clipped`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openGrid(
        page,
        "/orders?layout=table&group=status_code,channel,region",
      );
      await expect(page.locator('[data-group][data-depth="0"]')).toHaveCount(7);
      await toggle(page, '["paid"]').click();
      await expect
        .poll(() => page.locator('[data-group][data-depth="1"]').count())
        .toBeGreaterThan(0);
      const second = page.locator('[data-group][data-depth="1"]').first();
      await toggle(
        page,
        (await second.getAttribute("data-group")) ?? "",
      ).click();
      await expect
        .poll(() => page.locator('[data-group][data-depth="2"]').count())
        .toBeGreaterThan(0);
      await expect(page.locator("[data-group-header]")).toHaveText("Group");
      const header = page.locator('[data-header="total"]');
      await header.scrollIntoViewIfNeeded();
      for (const depth of [0, 1, 2]) {
        const row = page.locator(`[data-group][data-depth="${depth}"]`).first();
        const sum = row.locator('[data-total-field="total"]');
        await expect(sum).toHaveText(/\d/);
        const [cellBox, headerBox] = [
          await sum.boundingBox(),
          await header.boundingBox(),
        ];
        expect(Math.round(cellBox?.x ?? -1)).toBe(
          Math.round(headerBox?.x ?? -2),
        );
        expect(Math.round(cellBox?.width ?? -1)).toBe(
          Math.round(headerBox?.width ?? -2),
        );
      }
      const clipped = await page.locator("[data-group]").evaluateAll((rows) =>
        rows.flatMap((row) => {
          const cell = row.querySelector<HTMLElement>(".qg-group-cell");
          const sum = row.querySelector<HTMLElement>(
            '[data-total-field="total"]',
          );
          const count = cell?.querySelector(".qg-group-count");
          const frame = cell?.getBoundingClientRect();
          const end = count?.getBoundingClientRect();
          const groupCut =
            !frame ||
            !end ||
            end.right > frame.right + 1 ||
            end.left < frame.left - 1;
          const sumCut =
            !sum ||
            [...row.querySelectorAll<HTMLElement>("[data-total-field]")].some(
              (cell) => cell.scrollWidth > cell.clientWidth,
            );
          return groupCut || sumCut ? [row.getAttribute("data-group")] : [];
        }),
      );
      expect(clipped).toEqual([]);
      const cut = await scroller(page).evaluate((root) =>
        [
          ...root.querySelectorAll<HTMLElement>(
            "[data-header] .qg-header-label, .qg-total-row [data-total-field], [data-total-field] .qg-total-value",
          ),
        ]
          .filter((element) => {
            const cell = element.closest<HTMLElement>(
              "[data-header], .qg-cell",
            );
            const inner = element.getBoundingClientRect();
            const outer = cell?.getBoundingClientRect();
            return (
              element.scrollWidth > element.clientWidth ||
              !outer ||
              inner.right > outer.right + 1 ||
              inner.left < outer.left - 1
            );
          })
          .map(
            (element) =>
              element.closest<HTMLElement>("[data-header]")?.dataset.header ??
              `total:${element.closest<HTMLElement>("[data-total-field]")?.dataset.totalField}`,
          ),
      );
      expect(cut).toEqual([]);
    });
  }
});
