import type { Page } from "@playwright/test";

import { STOREFRONT_PAGE_SIZE as PAGE } from "../src/core/storefront/storefront-grid-def";
import { expect, groupButton, open, openGrid, test } from "./fixtures";

const WIDTHS = [1500, 800, 375];

// Every text-bearing element of each match lies inside the match, and the match scrolls neither way: nothing is clipped or overlaps its edge.
async function listEscapes(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluateAll((elements) =>
    elements.flatMap((element) => {
      const box = element.getBoundingClientRect();
      const problems: string[] = [];
      if (
        element.scrollWidth > element.clientWidth + 1 ||
        element.scrollHeight > element.clientHeight + 1
      ) {
        problems.push(`${element.className} scrolls`);
      }
      for (const inner of element.querySelectorAll("bdi, h3, strong, dt, dd")) {
        const rect = inner.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          continue;
        }
        if (
          rect.left < box.left - 1 ||
          rect.right > box.right + 1 ||
          rect.top < box.top - 1 ||
          rect.bottom > box.bottom + 1
        ) {
          problems.push(`${inner.textContent} escapes ${element.className}`);
        }
      }
      return problems;
    }),
  );
}

async function expectWhole(page: Page, selector: string) {
  await expect(page.locator(selector).first()).toBeVisible();
  expect(await listEscapes(page, selector)).toEqual([]);
}

test.describe("the application's content in the library's frames", () => {
  test("journey 3: the storefront's first page is product cards in the server's HTML, and scrolling to its end appends the next page of cards", async ({
    page,
    request,
  }) => {
    const html = await (await request.get("/storefront")).text();
    expect(html.match(/data-product-card=/g)?.length).toBe(PAGE);
    expect(html).toContain('class="qg-card qg-card-custom"');

    await open(page, "/storefront");
    const cards = page.locator("[data-part=paged-items] [data-product-card]");
    await expect(cards).toHaveCount(PAGE);
    await expect(cards.first().locator("h3")).not.toBeEmpty();
    await page.mouse.move(700, 500);
    for (let step = 0; step < 6; step += 1) {
      await page.mouse.wheel(0, 2000);
    }
    await expect(cards.nth(PAGE).locator("h3")).not.toBeEmpty();
  });

  test("journey 4: an order number opens the panel with the summary and the fields grouped under headings", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-row-open]").first().click();
    const panel = page.locator("[data-part=row-panel]");
    const summary = panel.locator("[data-order-summary]");
    await expect(summary).toBeVisible();
    await expect(summary.locator(".order-status")).not.toBeEmpty();
    await expect(summary.locator("[data-card-figure]")).toContainText("R");
    for (const [group, field] of [
      ["Order", "priority"],
      ["Fulfilment", "paid_at"],
      ["Customer", "region"],
    ]) {
      const section = panel.locator(`[data-panel-group="${group}"]`);
      await expect(section.getByRole("heading", { name: group })).toBeVisible();
      await expect(
        section.locator(`[data-panel-field="${field}"] dt`),
      ).not.toBeEmpty();
    }
    await expect(panel.locator("[data-customer-orders]")).toBeVisible();
    await expect(panel.locator("[data-part=row-panel-section]")).toHaveCount(0);
  });

  test("journey 5: grouped by status, each header shows the status pill and count, named by its text, and Enter toggles it", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await groupButton(page).click();
    await page.locator('[data-group-entry="status_code"]').click();
    await page.keyboard.press("Escape");
    const toggle = page.locator("[data-group-toggle]").first();
    await expect(toggle).toBeVisible();
    const pill = page.locator("[data-group-value] .order-status").first();
    await expect(pill).toBeVisible();
    const text = (await pill.textContent()) ?? "";
    expect(text).not.toBe("");
    await expect(toggle).toHaveAccessibleName(`${text} group`);
    await expect(page.locator("[data-group-count]").first()).toHaveText(
      /^\(\d[\d,\s]*\)$/,
    );
    const expanded = await toggle.getAttribute("aria-expanded");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).not.toHaveAttribute("aria-expanded", expanded ?? "");
  });

  for (const width of WIDTHS) {
    test(`at ${width}px the board cards, storefront cards, panel body and sidebar are whole`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, "/orders?layout=board&f.channel.in=phone");
      await expect(page.locator("[data-order-card]").first()).toBeVisible();
      const tall = await page
        .locator(".qg-board-card")
        .first()
        .evaluate((element) => element.getBoundingClientRect().height);
      expect(tall).toBeGreaterThan(90);
      await expectWhole(page, ".qg-board-card");

      await open(page, "/storefront");
      await expectWhole(page, "[data-part=paged-items] .qg-card");
      if (width >= 768) {
        await expectWhole(page, "[data-part=filter-sidebar]");
      }

      await open(page, "/orders?layout=table");
      await page.locator("[data-row-open]").first().click();
      await expectWhole(page, ".demo-panel-body");
    });
  }
});
