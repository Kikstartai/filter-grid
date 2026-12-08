import type { Locator, Page } from "@playwright/test";

import { expect, open, openGrid, search, test, total } from "./fixtures";

const WIDTHS = [1500, 800, 375];

async function expectWhole(page: Page, locator: Locator, name: string) {
  const viewport = page.viewportSize()?.width ?? 0;
  await expect(
    locator.filter({ visible: true }).first(),
    `${name} shows`,
  ).toBeVisible();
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

    test("the count and an unavailable control's reason are whole", async ({
      page,
    }) => {
      await openGrid(page, "/orders");
      await expect(page.locator("[data-count]")).toBeVisible();
      await expectWhole(page, page.locator("[data-count]"), "the count");
      await openGrid(page, "/editing");
      await page.locator("[data-edit-start]").click();
      await expect(page).toHaveURL(/edit=1/);
      await page
        .locator('[data-part=filter-pills] [data-pill="status"]')
        .click();
      const reasons = page.locator(
        "[data-part=pill-filter] [data-field-reason]",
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
      await openGrid(page, "/orders?f.status_code.in=paid");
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

    test("the board's totals strip shows every sum without scrolling", async ({
      page,
    }) => {
      await open(page, "/orders?f.channel.in=phone&layout=board");
      const sums = total(page).locator("[data-total-sum]");
      await expect(sums).toHaveCount(2);
      await expectWhole(page, sums, "a board total's sum");
      expect(
        await total(page).evaluate(
          (strip) => strip.scrollWidth <= strip.clientWidth + 1,
        ),
      ).toBe(true);
    });

    test("a long preset label, applied and Modified, reads whole in the Views trigger and panel", async ({
      page,
    }) => {
      await openGrid(page, "/memory");
      const trigger = page.locator("[data-part=saved-views-trigger]");
      await trigger.click();
      const label = "High-priority tasks still waiting for work or review";
      const apply = page.locator(
        `[data-preset-view="${label}"] [data-preset-apply]`,
      );
      await apply.click();
      await expect(apply).toHaveAttribute("aria-pressed", "true");
      await expectWhole(page, apply, "a preset's apply button");
      await page.keyboard.press("Escape");
      await search(page, "report");
      const badge = trigger.locator("[data-view-modified]");
      await expect(badge).toBeVisible();
      await expect(trigger.locator("[data-view-applied]")).toHaveText(label);
      await expectWhole(page, trigger, "the Views trigger");
      const overlap = await trigger.evaluate((element) => {
        const boxes = [...element.children].map((child) =>
          child.getBoundingClientRect(),
        );
        return boxes.some((a, at) =>
          boxes
            .slice(at + 1)
            .some(
              (b) =>
                a.left < b.right - 1 &&
                b.left < a.right - 1 &&
                a.top < b.bottom - 1 &&
                b.top < a.bottom - 1,
            ),
        );
      });
      expect(overlap).toBe(false);
      await trigger.click();
      await expectWhole(page, apply, "a modified preset's apply button");
    });

    test("each lane's label and count sit side by side, whole", async ({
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

for (const width of WIDTHS) {
  test.describe(`the new look at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the Sort and Group buttons, a pill and its value read whole, on screen", async ({
      page,
    }) => {
      await openGrid(
        page,
        "/orders?f.status_code.in=paid&f.status_code.in=shipped&sort=created_at.desc,total.asc&group=status_code,region&layout=table",
      );
      const bar = page.locator("[data-part=filter-bar]");
      await expectWhole(
        page,
        bar.locator("[data-part=sort-button]"),
        "the Sort button",
      );
      await expectWhole(
        page,
        bar.locator("[data-part=group-button]"),
        "the Group button",
      );
      const pill = page.locator('[data-pill="status_code"]');
      await expect(pill).toHaveText("Status: Paid, Shipped");
      await expectWhole(page, pill, "an active pill");
      await pill.click();
      await expectWhole(
        page,
        page.locator("[data-part=pill-filter] .qg-choice-label"),
        "a choice in the pill's list",
      );
    });

    test("the storefront's toolbar and active pills read whole, on screen", async ({
      page,
    }) => {
      await open(page, "/storefront?f.category.in=kitchen&f.in_stock.in=true");
      await expectWhole(
        page,
        page.locator("[data-part=filter-sidebar-trigger]"),
        "the Filters button",
      );
      await expectWhole(
        page,
        page.locator("[data-part=sort-button]"),
        "the Sort button",
      );
      await expectWhole(
        page,
        page.locator("[data-part=filter-pills] .qg-pill-trigger"),
        "an active pill",
      );
    });
  });
}
