import type { Locator, Page } from "@playwright/test";

import {
  closeFilter,
  expect,
  openFilter,
  openGrid,
  pills,
  timeOutFilter,
  test,
} from "./fixtures";

const WIDTHS = [1500, 800, 375];

// A pill row scrolls sideways on a narrow screen, so a pill is only checked for being cut, not for being on screen.
async function expectWhole(
  page: Page,
  locator: Locator,
  name: string,
  { scrolls = false } = {},
) {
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
    if (scrolls) {
      continue;
    }
    expect(box.left, `${name} starts on screen`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${name} ends on screen`).toBeLessThanOrEqual(
      viewport + 1,
    );
  }
}

for (const width of WIDTHS) {
  test.describe(`the redesigned controls at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the pill labels from the defs and the Add filter menu read whole", async ({
      page,
    }) => {
      await openGrid(
        page,
        "/orders?f.status_code.in=paid&f.channel.in=phone&f.created_at.between=2026-01-01T00:00:00.000000Z..2026-01-31T23:59:59.999999Z",
      );

      await expectWhole(page, pills(page).locator("[data-pill]"), "pill", {
        scrolls: true,
      });
      const trigger = pills(page).locator("[data-part=add-filter-trigger]");
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await expectWhole(
        page,
        page.locator("[data-part=add-filter-menu] [data-add-filter]"),
        "Add filter item",
      );
    });

    test("the header menu of a sortable column reads whole", async ({
      page,
    }) => {
      await openGrid(page, "/orders?view-type=table");
      await page.locator('[data-header="total"]').hover();
      await page.locator('[data-header-menu="total"]').click();
      await expectWhole(
        page,
        page.locator("[data-part=header-menu] [data-header-menu-item]"),
        "header menu item",
      );
    });

    test("the view type switch and the columns menu marks read whole", async ({
      page,
    }) => {
      await openGrid(page, "/orders");
      await expectWhole(
        page,
        page.locator("[data-view-type]"),
        "view type option",
      );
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
      await timeOutFilter(page, "note");
      const panel = await openFilter(page, "note");
      await panel.locator('[data-filter="note.value"]').fill("gift");
      await panel.locator('[data-filter="note.value"]').press("Enter");
      await expect(page).toHaveURL(/f\.note\./);
      await closeFilter(page);
      await expectWhole(
        page,
        page.locator('[data-feed-state="error"]'),
        "refusal message",
      );
    });
  });
}
