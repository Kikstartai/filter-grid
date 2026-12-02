import type { Locator, Page } from "@playwright/test";

import { expect, open, openGrid, test, total } from "./fixtures";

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

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the capped count, the Exact count and an unavailable control's reason are whole", async ({
      page,
    }) => {
      await openGrid(page, "/orders");
      await expect(page.locator("[data-count-exact]")).toBeVisible();
      await expectWhole(page, page.locator("[data-count]"), "the count");
      await expectWhole(
        page,
        page.locator("[data-count-exact]"),
        "the Exact count button",
      );
      await openGrid(page, "/editing");
      await page.locator("[data-edit-start]").click();
      await expect(page).toHaveURL(/edit=1/);
      await page.locator("[data-part=filter-sidebar-trigger]").click();
      const reasons = page.locator(
        "[data-part=filter-sidebar] [data-field-reason]",
      );
      await expect(reasons.first()).toHaveText(
        "Leave Edit mode to change this.",
      );
      await expect(reasons.first()).toBeInViewport({ ratio: 1 });
      await expectWhole(
        page,
        reasons.first(),
        "an unavailable control's reason",
      );
    });

    test("the facet note, the facet counts and the live totals read whole, on screen", async ({
      page,
    }) => {
      await openGrid(page, "/orders?f.status_code.any_of=paid");
      await expectWhole(page, page.locator(".qg-facet-note"), "the facet note");
      const paid = page.locator('[data-facet="paid"] [data-facet-count]');
      await expect(paid).toHaveText(/\d/);
      await paid.scrollIntoViewIfNeeded();
      await expectWhole(page, paid, "a facet count");
      const sum = total(page).locator(
        "[data-total-field=total] [data-total-sum]",
      );
      await expect(sum).toHaveText(/\d/);
      await sum.scrollIntoViewIfNeeded();
      await expectWhole(page, sum, "the total's sum");
    });

    test("each lane's label and capped count sit side by side, whole", async ({
      page,
    }) => {
      await open(page, "/orders?layout=board");
      const head = page.locator(".qg-board-column-head").first();
      await expect(head).toBeVisible();
      await expectWhole(
        page,
        page.locator("[data-column-count]").first(),
        "a lane count",
      );
      const overlap = await head.evaluate((element) => {
        const [label, count] = [...element.children].map((child) =>
          child.getBoundingClientRect(),
        );
        return label.right > count.left + 1 && count.width > 0;
      });
      expect(overlap).toBe(false);
    });
  });
}
