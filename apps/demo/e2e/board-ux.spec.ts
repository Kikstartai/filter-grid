import type { Page } from "@playwright/test";

import { center, expect, open, sortButton, test } from "./fixtures";

const BOARD = "/orders?layout=board&f.channel.in=phone";
const LANES = [
  "completed",
  "shipped",
  "paid",
  "pending",
  "cancelled",
  "refunded",
  "failed",
];
const WIDTHS = [1500, 800, 375];

async function openBoard(page: Page) {
  await open(page, BOARD);
  await expect(page.locator("[data-column]")).toHaveCount(LANES.length);
  await expect(
    page.locator('[data-column="paid"] [data-card]').first(),
  ).toBeVisible();
}

const laneTops = (page: Page) =>
  page
    .locator("[data-column]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().top),
    );

const listClosed = (page: Page) =>
  page
    .locator("[data-column][data-closed]")
    .evaluateAll((elements) =>
      elements.map((element) => (element as HTMLElement).dataset.column),
    );

// Whether anything in the board's top row is cut off or lies over a neighbour.
function readTopRow() {
  const top = document.querySelector<HTMLElement>("[data-part=board-top]");
  if (!top) {
    return "no top row";
  }
  const box = top.getBoundingClientRect();
  const problems: string[] = [];
  const shown = [...top.querySelectorAll<HTMLElement>("*")].filter(
    (element) =>
      getComputedStyle(element).visibility === "visible" &&
      element.getBoundingClientRect().width > 0,
  );
  for (const element of shown) {
    const rect = element.getBoundingClientRect();
    if (rect.left < box.left - 1 || rect.right > box.right + 1) {
      problems.push(`outside: ${element.className || element.tagName}`);
    }
    if (rect.bottom > box.bottom + 1 || rect.top < box.top - 1) {
      problems.push(`below: ${element.className || element.tagName}`);
    }
    if (element.scrollWidth > element.clientWidth + 1 && element.clientWidth) {
      const text = getComputedStyle(element).textOverflow;
      if (text !== "ellipsis") {
        problems.push(`clipped: ${element.className || element.tagName}`);
      }
    }
  }
  const columns = document
    .querySelector(".qg-board-columns")
    ?.getBoundingClientRect();
  if (columns && columns.top < box.bottom - 1) {
    problems.push("the lanes overlap the top row");
  }
  return problems.join(", ");
}

for (const width of WIDTHS) {
  test(`journey 1 at ${width}px: selecting and clearing a card moves no lane, and the top row is never clipped`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openBoard(page);
    const help = page.locator("[data-board-message]");
    await expect(help).toBeVisible();
    const before = await laneTops(page);
    expect(await page.evaluate(readTopRow)).toBe("");

    const card = page.locator("[data-column] [data-card]").first();
    await card.getByRole("checkbox", { name: "Select row" }).click();
    const bar = page.locator("[data-part=board-selection]");
    await expect(bar.getByRole("status")).toHaveText("1 selected");
    await expect(help).toBeHidden();
    expect(await laneTops(page)).toEqual(before);
    expect(await page.evaluate(readTopRow)).toBe("");

    await bar.getByRole("button", { name: "Clear selection" }).click();
    await expect(help).toBeVisible();
    await expect(
      bar.getByRole("button", { name: "Clear selection" }),
    ).toBeHidden();
    expect(await laneTops(page)).toEqual(before);
  });
}

test("journey 2: a hard reload of a board address never paints the table frame", async ({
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
      const switcher = document.querySelector("[data-part=layout-switch]");
      const table = switcher?.querySelector('[data-layout="table"]');
      if (shown(switcher) && table?.getAttribute("aria-checked") === "true") {
        seen.push("table selected");
      }
      const frame = getComputedStyle(document.documentElement)
        .getPropertyValue("--qg-orders--frame")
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
  await openBoard(page);
  await page.reload();
  await expect(page.locator("[data-column]")).toHaveCount(LANES.length);
  const seen = await page.evaluate(
    () => (window as unknown as { tableSeen: string[] }).tableSeen,
  );
  expect(seen).toEqual(["frame variable"]);
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue(
        "--qg-orders--frame",
      ),
    ),
  ).toBe("");
});

test("journey 2: the static HTML of a board address carries the script that reads the layout before the first paint", async ({
  request,
}) => {
  const html = await (await request.get(BOARD)).text();
  const script = html.indexOf("data-filter-grid=");
  expect(script).toBeGreaterThan(0);
  expect(script).toBeLessThan(html.indexOf('data-part="grid"'));
  expect(html).toContain("&quot;layoutName&quot;:&quot;layout&quot;");
  expect(html).toContain("listPendingVariables");
  expect(html).toMatch(/data-pending-layout[^>]*--qg-orders--pending, none/);
  expect(html).toMatch(/data-part="grid"[^>]*--qg-orders--frame, flex/);
  expect(html).toMatch(/data-part="layout-switch"[^>]*--qg-orders--switch/);
});

test("journey 3: the board in its manual order has no Sort button, and the table has it back", async ({
  page,
}) => {
  await openBoard(page);
  await expect(sortButton(page)).toHaveCount(0);
  await page
    .getByRole("radiogroup", { name: "Layout" })
    .getByRole("radio", { name: "Table" })
    .click();
  await expect(sortButton(page)).toBeVisible();
  await page
    .getByRole("radiogroup", { name: "Layout" })
    .getByRole("radio", { name: "List" })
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
      .locator(".qg-board-column", {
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
