import type { Locator, Page } from "@playwright/test";

import {
  cells,
  expect,
  expectCount,
  openGrid,
  test,
  texts,
} from "./fixtures.ts";
import { testSelectAll } from "./select-all.ts";

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function overlaps(items: Locator): Promise<string[]> {
  return items.evaluateAll((elements) => {
    const boxes = elements
      .map((element) => ({
        name:
          element.getAttribute("data-part") ??
          element.getAttribute("data-card") ??
          element.className,
        box: element.getBoundingClientRect(),
      }))
      .filter(({ box }) => box.width > 0 && box.height > 0);
    const found: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].box;
        const b = boxes[j].box;
        const apart =
          a.right <= b.left + 0.5 ||
          b.right <= a.left + 0.5 ||
          a.bottom <= b.top + 0.5 ||
          b.bottom <= a.top + 0.5;
        if (!apart) {
          found.push(`${boxes[i].name} / ${boxes[j].name}`);
        }
      }
    }
    return found;
  });
}

test("on a phone the table, its toolbar and the view type switch fit the screen without overlapping", async ({
  page,
}) => {
  await openGrid(page, "/table");
  await expect(page.locator(".fg-row").first()).toBeVisible();
  await expectNoSidewaysScroll(page);
  expect(await overlaps(page.locator("[data-part=filter-bar] > *"))).toEqual(
    [],
  );
  expect(
    await overlaps(
      page.locator(
        "[data-part=filter-bar], [data-part=filter-pills], [data-part=view-type-switch], [data-part=grid]",
      ),
    ),
  ).toEqual([]);
});

test("on a phone the card list draws whole cards that do not overlap", async ({
  page,
}) => {
  await openGrid(page, "/cards");
  await expect(page.locator("[data-card]").first()).toBeVisible();
  await expectNoSidewaysScroll(page);
  expect(await overlaps(page.locator("[data-card]"))).toEqual([]);
});

test("on a phone Filters opens the drawer, a filter added there narrows the rows, and the drawer closes", async ({
  page,
}) => {
  await openGrid(page, "/table");
  await expectCount(page, 40);
  await page.locator('[data-sidebar-toggle="drawer"]').click();
  const drawer = page.locator("[data-part=filter-sidebar]");
  await expect(drawer).toBeVisible();
  await expect(drawer.locator("[data-sidebar-close]")).toBeVisible();
  await drawer.locator("[data-part=sidebar-add]").click();
  await page.locator('[data-add-filter="status"]').click();
  await drawer.locator('[data-filter="status"] [data-option="done"]').click();
  await expect(page).toHaveURL(/f\.status\.in=done/);
  await expectCount(page, 13);
  await drawer.locator("[data-sidebar-close]").click();
  await expect(drawer).toHaveCount(0);
  expect(new Set(await texts(cells(page, "status")))).toEqual(
    new Set(["Done"]),
  );
});

testSelectAll("cards");
testSelectAll("list");
testSelectAll("table");
