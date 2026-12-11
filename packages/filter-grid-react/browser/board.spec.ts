import type { Page } from "@playwright/test";

import { listHarnessRows } from "./fixture.ts";
import {
  cells,
  dragTo,
  expect,
  expectCount,
  openBoard,
  test,
  texts,
} from "./fixtures.ts";

async function laneCounts(page: Page): Promise<Record<string, number>> {
  return page
    .locator("[data-column-count]")
    .evaluateAll((elements) =>
      Object.fromEntries(
        elements.map((element) => [
          (element as HTMLElement).dataset.columnCount,
          Number(element.textContent?.replace(/\D/g, "")),
        ]),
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

test("a card dragged to an allowed lane moves, the counts follow, and the memory source keeps the new status", async ({
  page,
}) => {
  await openBoard(page);
  await expect
    .poll(() => laneCounts(page))
    .toEqual({
      todo: 14,
      doing: 13,
      done: 13,
    });
  const moving = await firstCard(page, "todo");
  const title = String(
    listHarnessRows().find((row) => row.id === moving)?.title,
  );
  await dragTo(
    page,
    page.locator(`[data-card="${moving}"]`),
    page.locator('[data-column="doing"] [data-card]').nth(1),
  );
  await expect.poll(() => laneOf(page, moving)).toBe("doing");
  await expect
    .poll(() => laneCounts(page))
    .toEqual({
      todo: 13,
      doing: 14,
      done: 13,
    });
  await expect(page.locator("[data-board-message]")).not.toHaveAttribute(
    "data-error",
  );

  await page
    .locator('[data-part=view-type-switch] [data-view-type="table"]')
    .click();
  await expect(page).not.toHaveURL(/view-type=board/);
  await page.locator("[data-filter=search]").fill(title);
  await page.locator("[data-filter=search]").press("Enter");
  await expectCount(page, 1);
  expect(await texts(cells(page, "status"))).toEqual(["Doing"]);
});

test("a card dragged to a lane the transitions do not allow stays where it was", async ({
  page,
}) => {
  await openBoard(page);
  await expect
    .poll(() => laneCounts(page))
    .toEqual({
      todo: 14,
      doing: 13,
      done: 13,
    });
  const moving = await firstCard(page, "todo");
  await dragTo(
    page,
    page.locator(`[data-card="${moving}"]`),
    page.locator('[data-column="done"] [data-card]').first(),
  );
  await expect.poll(() => laneOf(page, moving)).toBe("todo");
  expect(await laneCounts(page)).toEqual({ todo: 14, doing: 13, done: 13 });
  await expect(page.locator("[data-board-message]")).not.toHaveAttribute(
    "data-error",
  );
});
