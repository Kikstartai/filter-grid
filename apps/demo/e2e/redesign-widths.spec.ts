import type { Locator, Page } from "@playwright/test";

import { bar, expect, openGrid, refuseFilter, test } from "./fixtures";

const WIDTHS = [1500, 800, 375];

async function expectWhole(page: Page, locator: Locator, name: string) {
  const viewport = page.viewportSize()?.width ?? 0;
  const boxes = await locator.evaluateAll((elements) =>
    elements
      .filter((element) => (element as HTMLElement).offsetParent !== null)
      .map((element) => {
        const box = element.getBoundingClientRect();
        return {
          text: element.textContent ?? "",
          clipped: element.scrollWidth > element.clientWidth + 1,
          left: box.left,
          right: box.right,
        };
      }),
  );
  expect(boxes.length, `${name} shows`).toBeGreaterThan(0);
  for (const box of boxes) {
    expect({ name, text: box.text, clipped: box.clipped }).toEqual({
      name,
      text: box.text,
      clipped: false,
    });
    expect(box.left, `${name} starts on screen`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${name} ends on screen`).toBeLessThanOrEqual(
      viewport + 1,
    );
  }
}

async function openSidebar(page: Page): Promise<Locator> {
  await page.locator("[data-part=filter-sidebar-trigger]").click();
  const sidebar = page.locator("[data-part=filter-sidebar]");
  await expect(sidebar).toBeVisible();
  const viewport = page.viewportSize()?.width ?? 0;
  await expect
    .poll(async () => (await sidebar.boundingBox())?.x ?? viewport)
    .toBeLessThan(viewport);
  await expect
    .poll(async () => {
      const box = await sidebar.boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0);
    })
    .toBeLessThanOrEqual(viewport + 1);
  return sidebar;
}

for (const width of WIDTHS) {
  test.describe(`the redesigned controls at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the filter labels from the defs and the Add filter menu read whole", async ({
      page,
    }) => {
      await openGrid(page, "/orders");
      const sidebar = await openSidebar(page);
      await expectWhole(
        page,
        sidebar.locator(".qg-field-label"),
        "filter label",
      );
      await sidebar.locator("[data-part=add-filter-trigger]").click();
      await expectWhole(
        page,
        page.locator("[data-part=add-filter-menu] [data-add-filter]"),
        "Add filter item",
      );
    });

    test("the header menu of a sortable column reads whole", async ({
      page,
    }) => {
      await openGrid(page, "/orders?layout=table");
      await page.locator('[data-header="total"]').hover();
      await page.locator('[data-header-menu="total"]').click();
      await expectWhole(
        page,
        page.locator("[data-part=header-menu] [data-header-menu-item]"),
        "header menu item",
      );
    });

    test("the layout switch and the columns menu marks read whole", async ({
      page,
    }) => {
      await openGrid(page, "/orders");
      await expectWhole(page, page.locator("[data-layout]"), "layout option");
      const trigger = page.locator("[data-part=columns-menu-trigger]");
      if (await trigger.isVisible()) {
        await trigger.click();
        await expectWhole(
          page,
          page.locator("[data-part=columns-menu] [data-column-mark]"),
          "columns menu mark",
        );
      }
    });

    test("a refusal's message reads whole in the status line", async ({
      page,
    }) => {
      await openGrid(page, "/orders");
      await refuseFilter(page, "note", "filter_not_indexed", { field: "note" });
      const inBar = await bar(page)
        .locator('[data-filter="note.value"]')
        .isVisible();
      const scope = inBar ? bar(page) : await openSidebar(page);
      await scope.locator('[data-filter="note.value"]').fill("gift");
      await scope.locator('[data-filter="note.value"]').press("Enter");
      await expectWhole(
        page,
        page.locator('[data-feed-state="error"]'),
        "refusal message",
      );
    });
  });
}
