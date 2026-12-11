import type { Page } from "@playwright/test";

import { createDemoPool } from "../src/lib/db/pool";
import { center, dragTo, expect, open, test } from "./fixtures";
import { readSentRequest } from "./grid-oracle";

const BOARD = "/orders?view-type=board&f.channel.in=phone";

async function laneCounts(page: Page): Promise<Record<string, number>> {
  return page.locator("[data-column-count]").evaluateAll((elements) =>
    Object.fromEntries(
      elements
        .map((element) => [
          (element as HTMLElement).dataset.columnCount,
          element.textContent?.replace(/\D/g, "") ?? "",
        ])
        .filter(([, digits]) => digits !== "")
        .map(([lane, digits]) => [lane, Number(digits)]),
    ),
  );
}

const laneOf = (page: Page, card: string) =>
  page
    .locator(`[data-card="${card}"]`)
    .evaluate(
      (element) =>
        element.closest<HTMLElement>("[data-column]")?.dataset.column,
    );

async function firstCard(page: Page, lane: string): Promise<string> {
  const card = page.locator(`[data-column="${lane}"] [data-card]`).first();
  await expect(card).toBeVisible();
  return (await card.getAttribute("data-card")) ?? "";
}

async function laneCards(page: Page, lane: string, n: number) {
  const cards = page.locator(`[data-column="${lane}"] [data-card]`);
  await expect(cards.nth(n - 1)).toBeVisible();
  return (
    await cards.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-card") ?? ""),
    )
  ).slice(0, n);
}

// The move is saved by the server action moveOrders after the card moves on screen, so a reload waits for its POST to answer.
const savedMove = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.request().headers()["next-action"] !== undefined,
  );

async function moveByKeyboard(page: Page, card: string, key: string) {
  await page.locator(`[data-card="${card}"]`).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press(key);
  await page.keyboard.press("Space");
}

async function openBoard(page: Page) {
  await open(page, BOARD);
  await expect(page.locator("[data-column]")).toHaveCount(7);
  await expect
    .poll(async () => Object.keys(await laneCounts(page)).length)
    .toBe(7);
}

test.describe.configure({ mode: "serial" });

test("board moves by keyboard and pointer, and the lane counts follow", async ({
  page,
}) => {
  await openBoard(page);
  const before = await laneCounts(page);

  const pending = await firstCard(page, "pending");
  await moveByKeyboard(page, pending, "ArrowLeft");
  await expect.poll(() => laneOf(page, pending)).toBe("paid");
  await expect
    .poll(async () => (await laneCounts(page)).pending)
    .toBe(before.pending - 1);
  await expect
    .poll(async () => (await laneCounts(page)).paid)
    .toBe(before.paid + 1);

  const completed = await firstCard(page, "completed");
  await page.locator(`[data-card="${completed}"]`).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => laneOf(page, completed)).toBe("refunded");
  await page.keyboard.press("Escape");
  await expect.poll(() => laneOf(page, completed)).toBe("completed");
});

test("journey 6: a move to another lane and a move within a lane both persist through the application's callbacks", async ({
  page,
}) => {
  await openBoard(page);
  const counts = await laneCounts(page);
  const moving = await firstCard(page, "pending");
  const target = page.locator('[data-column="paid"] [data-card]').nth(1);
  await dragTo(page, page.locator(`[data-card="${moving}"]`), target);
  await expect.poll(() => laneOf(page, moving)).toBe("paid");
  await expect
    .poll(async () => (await laneCounts(page)).paid)
    .toBe(counts.paid + 1);

  const [first, second, third] = await laneCards(page, "shipped", 3);
  await dragTo(
    page,
    page.locator(`[data-card="${first}"]`),
    page.locator(`[data-card="${second}"]`),
  );
  await expect
    .poll(() => laneCards(page, "shipped", 3))
    .toEqual([second, first, third]);
  const placed = await laneCards(page, "shipped", 3);

  // The move is saved after the card moves on screen, so the reload waits for the save to land.
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.locator("[data-column]")).toHaveCount(7);
  await expect.poll(() => laneOf(page, moving)).toBe("paid");
  await expect.poll(() => laneCards(page, "shipped", 3)).toEqual(placed);
});

test("the board refuses a move the transitions do not allow", async ({
  page,
}) => {
  await openBoard(page);
  const before = await laneCounts(page);

  const across = await firstCard(page, "paid");
  await dragTo(
    page,
    page.locator(`[data-card="${across}"]`),
    page.locator('[data-column="completed"] [data-card]').first(),
  );
  await expect.poll(() => laneOf(page, across)).toBe("paid");

  const gap = await firstCard(page, "paid");
  const from = await center(page.locator(`[data-card="${gap}"]`));
  const edge = await page
    .locator("[data-column=shipped]")
    .evaluate((element) => element.getBoundingClientRect().right + 6);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(edge, from.y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => laneOf(page, gap)).toBe("paid");
  expect(await laneCounts(page)).toEqual(before);
});

test("journey 7: the view type switch reads every lane's first page in one request, and scrolling one lane to its end reads only that lane's next page", async ({
  page,
}) => {
  const lanes: string[] = [];
  const pages: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/orders/lanes") {
      lanes.push(url.href);
    }
    // The toolbar's count (a limit of 0) waits for the table's rows, not the scroll, so it may land at any point here.
    if (
      url.pathname === "/api/orders/rows" &&
      readSentRequest(url.href)?.limit !== 0
    ) {
      pages.push(url.href);
    }
  });
  await open(page, "/orders?f.channel.in=phone");
  await page
    .locator('[data-part=view-type-switch] [data-view-type="board"]')
    .click();
  await expect(page.locator("[data-column]")).toHaveCount(7);
  const cards = page.locator('[data-column="pending"] [data-card]');
  await expect(cards.first()).toBeVisible();
  expect(lanes).toHaveLength(1);
  const first = await cards.count();
  pages.length = 0;
  await cards.first().hover();
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, 2000);
      return pages.length;
    })
    .toBeGreaterThan(0);
  expect(lanes).toHaveLength(1);
  expect(pages).toHaveLength(1);
  expect(readSentRequest(pages[0])?.filters).toContainEqual({
    field: "status_code",
    op: "in",
    values: ["pending"],
  });
  await expect.poll(() => cards.count()).toBeGreaterThan(first);
});

test("journey 4: the view type switch opens the board, and a card dragged to another lane stays there after a reload", async ({
  page,
}) => {
  await open(page, "/orders?f.channel.in=phone");
  await page
    .locator('[data-part=view-type-switch] [data-view-type="board"]')
    .click();
  await expect(page).toHaveURL(/view-type=board/);
  await expect(page.locator("[data-column]")).toHaveCount(7);
  const moving = await firstCard(page, "pending");
  const target = page.locator('[data-column="failed"] [data-card]').first();
  const start = await center(page.locator(`[data-card="${moving}"]`));
  await page.mouse.move(start.x, start.y);
  await page.mouse.wheel(1000, 0);
  await expect(target).toBeInViewport({ ratio: 1 });
  const saved = savedMove(page);
  await dragTo(page, page.locator(`[data-card="${moving}"]`), target);
  await expect.poll(() => laneOf(page, moving)).toBe("failed");
  await saved;
  await page.reload();
  await expect(page.locator("[data-column]")).toHaveCount(7);
  await expect.poll(() => laneOf(page, moving)).toBe("failed");

  // Failed goes back to pending, so the journey leaves the lanes as it found them.
  const restored = savedMove(page);
  await moveByKeyboard(page, moving, "ArrowLeft");
  await expect.poll(() => laneOf(page, moving)).toBe("pending");
  await restored;
});

async function restoreStatus(id: string, status: string) {
  const pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  await pool.query("UPDATE orders SET status_code = $2 WHERE id = $1", [
    id,
    status,
  ]);
  await pool.end();
}

async function dragFrom(
  page: Page,
  from: { x: number; y: number },
  lane: string,
) {
  const to = await center(page.locator(`[data-column="${lane}"]`));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, from.y, { steps: 20 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

const hasSelectedText = (page: Page) =>
  page.evaluate(() => (window.getSelection()?.toString() ?? "") !== "");

test("journey 4: a Paid card dragged by its body to Shipped moves, saves, and selects no text", async ({
  page,
}) => {
  await openBoard(page);
  const before = await laneCounts(page);
  const moving = await firstCard(page, "paid");
  const card = page.locator(`[data-card="${moving}"]`);
  const box = await card.boundingBox();
  if (!box) {
    throw new Error("no card box");
  }
  const saved = savedMove(page);
  try {
    await dragFrom(
      page,
      { x: box.x + box.width / 2, y: box.y + box.height - 12 },
      "shipped",
    );
    await expect.poll(() => laneOf(page, moving)).toBe("shipped");
    await expect
      .poll(async () => (await laneCounts(page)).shipped)
      .toBe(before.shipped + 1);
    await expect
      .poll(async () => (await laneCounts(page)).paid)
      .toBe(before.paid - 1);
    expect(await hasSelectedText(page)).toBe(false);
    await saved;
    await page.reload();
    await expect(page.locator("[data-column]")).toHaveCount(7);
    await expect.poll(() => laneOf(page, moving)).toBe("shipped");
  } finally {
    await restoreStatus(moving, "paid");
  }
});

test("journey 5: a card dragged by its title moves, and a title clicked without moving opens its row", async ({
  page,
}) => {
  await openBoard(page);
  const moving = await firstCard(page, "pending");
  const title = page.locator(`[data-card="${moving}"] .fg-row-open`);
  const from = await center(title);
  const saved = savedMove(page);
  try {
    await dragFrom(page, from, "paid");
    await expect.poll(() => laneOf(page, moving)).toBe("paid");
    expect(await hasSelectedText(page)).toBe(false);
    await expect(page.locator("[data-part=row-panel]")).toHaveCount(0);
    await saved;
  } finally {
    await restoreStatus(moving, "pending");
  }

  const other = await firstCard(page, "shipped");
  await page.locator(`[data-card="${other}"] .fg-row-open`).click();
  await expect(page.locator(`[data-card="${other}"]`)).toHaveAttribute(
    "data-open-row",
    "",
  );
});

test("journey 1 of the composition: the board draws the order card, a tall card is whole, and a drag lands at the pointed position after a reload", async ({
  page,
}) => {
  await openBoard(page);
  const card = page.locator('[data-column="pending"] [data-card]').first();
  await expect(card.locator("[data-order-card]")).toBeVisible();
  const fit = await card.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    overflow: element.scrollHeight - element.clientHeight,
  }));
  expect(fit.height).toBeGreaterThan(90);
  expect(fit.overflow).toBeLessThanOrEqual(1);

  const moving = await firstCard(page, "pending");
  const [, second] = await laneCards(page, "paid", 2);
  const saved = savedMove(page);
  await dragTo(
    page,
    page.locator(`[data-card="${moving}"]`),
    page.locator(`[data-card="${second}"]`),
  );
  await expect
    .poll(async () => (await laneCards(page, "paid", 2))[1])
    .toBe(moving);
  await saved;
  await page.reload();
  await expect(page.locator("[data-column]")).toHaveCount(7);
  await expect
    .poll(async () => (await laneCards(page, "paid", 2))[1])
    .toBe(moving);
});
