import type { Page } from "@playwright/test";

import { center, expect, open, sortButton, test } from "./fixtures";

const BOARD = "/orders?view-type=board&f.channel.in=phone";
const STATIC_BOARD = "/memory?view-type=board";
const LANES = [
  "completed",
  "shipped",
  "paid",
  "pending",
  "cancelled",
  "refunded",
  "failed",
];

async function openBoard(page: Page) {
  await open(page, BOARD);
  await expect(page.locator("[data-column]")).toHaveCount(LANES.length);
  await expect(
    page.locator('[data-column="paid"] [data-card]').first(),
  ).toBeVisible();
}

const listClosed = (page: Page) =>
  page
    .locator("[data-column][data-closed]")
    .evaluateAll((elements) =>
      elements.map((element) => (element as HTMLElement).dataset.column),
    );

test("journey 2: a hard reload of a static page's fixed-order board address never paints the table frame or the Sort button", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { tableSeen: string[] }).tableSeen = seen;
    const shown = (element: Element | null) =>
      element !== null &&
      element.getBoundingClientRect().width > 0 &&
      getComputedStyle(element).visibility !== "hidden";
    const take = () => {
      if (shown(document.querySelector("[data-part=grid-header]"))) {
        seen.push("table header");
      }
      const switcher = document.querySelector("[data-part=view-type-switch]");
      const table = switcher?.querySelector('[data-view-type="table"]');
      if (shown(switcher) && table?.getAttribute("aria-checked") === "true") {
        seen.push("table selected");
      }
      if (shown(document.querySelector("[data-part=sort-button]"))) {
        seen.push("sort button");
      }
      const frame = getComputedStyle(document.documentElement)
        .getPropertyValue("--fg-tasks--frame")
        .trim();
      if (frame === "none" && !seen.includes("frame variable")) {
        seen.push("frame variable");
      }
    };
    new MutationObserver(take).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
    });
    const frame = () => {
      take();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await open(page, STATIC_BOARD);
  await expect(page.locator("[data-column]").first()).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-card]").first()).toBeVisible();
  await expect(sortButton(page)).toHaveCount(0);
  const seen = await page.evaluate(
    () => (window as unknown as { tableSeen: string[] }).tableSeen,
  );
  expect(seen).toEqual(["frame variable"]);
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue(
        "--fg-tasks--frame",
      ),
    ),
  ).toBe("");
});

for (const part of ["list", "cards"]) {
  test(`journey 2: a cold ${part} address keeps the Sort button in every frame it shows the rows`, async ({
    page,
  }) => {
    await page.addInitScript((name) => {
      const missing: string[] = [];
      (window as unknown as { sortMissing: string[] }).sortMissing = missing;
      const take = () => {
        const list = document.querySelector(`[data-part=${name}]`);
        const sort = document.querySelector("[data-part=sort-button]");
        if (
          list &&
          list.getBoundingClientRect().width > 0 &&
          (!sort || sort.getBoundingClientRect().width === 0)
        ) {
          missing.push("sort button");
        }
      };
      new MutationObserver(take).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
      });
      const frame = () => {
        take();
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }, part);
    await open(page, `/memory?view-type=${part}`);
    await page.reload();
    await expect(
      page.locator(`[data-part=${part}] [data-card]`).first(),
    ).toBeVisible();
    await expect(sortButton(page)).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as unknown as { sortMissing: string[] }).sortMissing,
      ),
    ).toEqual([]);
  });
}

test("journey 2: the static HTML of a board address carries the script that reads the view type before the first paint", async ({
  request,
}) => {
  const html = await (await request.get(STATIC_BOARD)).text();
  const script = html.indexOf("data-filter-grid=");
  expect(script).toBeGreaterThan(0);
  expect(script).toBeLessThan(html.indexOf('data-part="grid"'));
  expect(html).toContain("&quot;viewTypeName&quot;:&quot;view-type&quot;");
  expect(html).toContain("&quot;unsortedViewTypes&quot;:[&quot;board&quot;]");
  expect(html).toContain("listPendingVariables");
  expect(html).toMatch(/data-pending-layout[^>]*--fg-tasks--pending, none/);
  expect(html).toMatch(/data-part="grid"[^>]*--fg-tasks--frame, flex/);
  expect(html).toMatch(/data-part="view-type-switch"[^>]*--fg-tasks--switch/);
  expect(html).toMatch(/data-part="sort-button"[^>]*--fg-tasks--sort/);
});

test("journey 2: a page that renders from its address serves the board selected, with no table frame", async ({
  request,
}) => {
  const html = await (await request.get(BOARD)).text();
  expect(html).toMatch(/data-view-type="board"[^>]*aria-checked="true"/);
  expect(html).not.toContain('data-part="grid"');
});

test("journey 3: the board in its manual order has no Sort button, and the table has it back", async ({
  page,
}) => {
  await openBoard(page);
  await expect(sortButton(page)).toHaveCount(0);
  await page
    .getByRole("radiogroup", { name: "View type" })
    .getByRole("radio", { name: "Table" })
    .click();
  await expect(sortButton(page)).toBeVisible();
  await page
    .getByRole("radiogroup", { name: "View type" })
    .getByRole("radio", { name: "Cards" })
    .click();
  await expect(sortButton(page)).toBeVisible();
});

test("journey 4: while a Paid card is dragged, exactly the lanes it may not enter are dimmed", async ({
  page,
}) => {
  await openBoard(page);
  const card = page.locator('[data-column="paid"] [data-card]').first();
  const id = await card.getAttribute("data-card");
  const from = await center(card);
  const over = await center(page.locator('[data-column="completed"]'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(over.x, from.y, { steps: 20 });
  await expect
    .poll(() => listClosed(page))
    .toEqual(["completed", "pending", "failed"]);
  const completed = page.getByRole("list", { name: "Completed" });
  await expect(completed).toHaveAttribute("data-closed", "");
  expect(
    await page
      .locator(".fg-board-column", {
        has: page.locator('[data-column="completed"]'),
      })
      .evaluate((element) => Number(getComputedStyle(element).opacity)),
  ).toBeLessThan(1);
  await expect(page.getByRole("list", { name: "Shipped" })).not.toHaveAttribute(
    "data-closed",
  );
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => listClosed(page)).toEqual([]);
  await expect(
    page.locator(`[data-column="paid"] [data-card="${id}"]`),
  ).toHaveCount(1);
});

test("journey 6: a card moving by keyboard dims the closed lanes until Escape", async ({
  page,
}) => {
  await openBoard(page);
  const card = page.locator('[data-column="paid"] [data-card]').first();
  const id = await card.getAttribute("data-card");
  await card.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => listClosed(page))
    .toEqual(["completed", "pending", "failed"]);
  await page.keyboard.press("Escape");
  await expect.poll(() => listClosed(page)).toEqual([]);
  await expect(
    page.locator(`[data-column="paid"] [data-card="${id}"]`),
  ).toHaveCount(1);
});
