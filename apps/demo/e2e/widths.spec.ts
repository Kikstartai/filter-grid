import type { Locator, Page } from "@playwright/test";

import { expect, open, openGrid, test } from "./fixtures";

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

    test("the capped count, the unavailable Exact count and an unavailable operator's reason are whole", async ({
      page,
    }) => {
      await openGrid(page, "/orders");
      await expectWhole(page, page.locator("[data-count]"), "the count");
      await expectWhole(
        page,
        page.locator("[data-count-exact]"),
        "the Exact count button",
      );
      const operator = page.locator('[data-filter="total.op"]').first();
      if (await operator.isVisible()) {
        await operator.click();
        await expectWhole(
          page,
          page.locator("[data-option-reason]"),
          "an operator's reason",
        );
        await page.keyboard.press("Escape");
      }
    });

    test("the facet note and the totals reason read whole, on screen", async ({
      page,
    }) => {
      await openGrid(page, "/orders?f.status_code.any_of=paid");
      await expectWhole(page, page.locator(".qg-facet-note"), "the facet note");
      await expectWhole(
        page,
        page.locator("[data-total-reason]:not([aria-hidden])"),
        "the totals reason",
      );
    });

    test("each lane's label and capped count sit side by side, whole", async ({
      page,
    }) => {
      await open(page, "/orders?view=board");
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
