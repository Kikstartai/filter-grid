import {
  attrs,
  closeFilter,
  expect,
  expectCount,
  expectFirstCellsFit,
  expectNoSidewaysScroll,
  visibleHandles,
  apiCount,
  filterPanel,
  open,
  openFilter,
  pills,
  sortButton,
  test,
} from "./fixtures";

import type { Page } from "@playwright/test";

const cards = (page: Page) => page.locator("[data-part=cards]");

async function openCards(page: Page, path: string) {
  await open(page, path);
  await expect(page.locator("[data-card]").first()).toBeVisible();
}

async function box(page: Page, selector: string) {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) {
    throw new Error(`${selector} has no box`);
  }
  return found;
}

test("a phone opens the orders as cards", async ({ page }) => {
  await openCards(page, "/orders");
  await expect(page).toHaveURL(/view-type=cards/);
  await expect(cards(page)).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("a phone keeps the Table the user picked across a reload", async ({
  page,
}) => {
  await openCards(page, "/orders");
  await page.getByRole("radio", { name: "Table" }).click();
  await expect(page.locator("[data-part=grid]")).toBeVisible();
  await expect(page).not.toHaveURL(/view-type=/);
  await page.reload();
  await expect(page.locator("[data-part=grid]")).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/view-type=cards/);
});

test("a phone with nothing picked still opens the orders as cards", async ({
  page,
}) => {
  await page.goto("/orders");
  await page.evaluate(() => window.localStorage.clear());
  await openCards(page, "/orders");
  await expect(page).toHaveURL(/view-type=cards/);
});

test("a shared link to the Table is not remembered as the user's pick", async ({
  page,
}) => {
  await page.goto("/orders");
  await page.evaluate(() => window.localStorage.clear());
  await open(page, "/orders?view-type=table");
  await expect(page.locator("[data-part=grid]")).toBeVisible();
  await openCards(page, "/orders");
  await expect(page).toHaveURL(/view-type=cards/);
});

test("a phone keeps the filters of a shared URL in the cards", async ({
  page,
}) => {
  await openCards(
    page,
    "/orders?f.status_code.in=paid&f.status_code.in=shipped",
  );
  await expect(page).toHaveURL(/view-type=cards/);
  await expect(page).toHaveURL(
    /f\.status_code\.in=paid&f\.status_code\.in=shipped/,
  );
});

test("the grid features page stays in the grid on a phone", async ({
  page,
}) => {
  await open(page, "/features");
  await expect(page.locator("[data-part=grid]")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).not.toHaveURL(/view-type=/);
});

test("a view type named in the URL is kept", async ({ page }) => {
  await open(page, "/orders?view-type=board");
  await expect(page.locator("[data-part=board]")).toBeVisible();
  await expect(page).toHaveURL(/view-type=board/);
});

test("the results take at least half the screen", async ({ page }) => {
  await openCards(page, "/orders");
  const viewport = page.viewportSize();
  const results = await box(page, "[data-part=cards]");
  expect(results.height).toBeGreaterThanOrEqual((viewport?.height ?? 0) / 2);
});

test("the bar holds the search on its own row above Sort", async ({ page }) => {
  await openCards(page, "/orders");
  const bar = page.locator("[data-part=filter-bar]");
  const shown = await bar
    .locator(":scope > [data-field]")
    .evaluateAll((fields) =>
      fields
        .filter((field) => field.getBoundingClientRect().width > 0)
        .map((field) => field.getAttribute("data-type")),
    );
  expect(shown).toEqual(["search"]);
  await expect(bar.locator(".fg-filter-control")).toHaveCount(0);
  await expect(sortButton(page)).toBeVisible();
  await expect(bar.locator("[data-part=group-button]")).toHaveCount(0);
  const search = await box(page, "[data-part=filter-bar] [data-type=search]");
  const sort = await box(page, "[data-part=sort-button]");
  const whole = await box(page, "[data-part=filter-bar]");
  expect(search.height).toBeLessThan(48);
  expect(search.width).toBeGreaterThanOrEqual(whole.width - 1);
  expect(sort.y).toBeGreaterThanOrEqual(search.y + search.height - 1);
  await expectNoSidewaysScroll(page);
});

test("at 320px the toolbar search shrinks to the bar, never the desktop's 13rem", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openCards(page, "/orders");
  const search = await box(page, "[data-part=filter-bar] [data-type=search]");
  const whole = await box(page, "[data-part=filter-bar]");
  expect(search.width).toBeGreaterThanOrEqual(whole.width - 1);
  expect(search.width).toBeLessThanOrEqual(320);
  await expectNoSidewaysScroll(page);
});

test("the pills keep every filter on one scrolling row", async ({ page }) => {
  await open(
    page,
    "/restyled?f.status_code.in=paid&f.region.in=gauteng&f.channel.in=web&f.created_at.in_period=last-7-days&f.total.gte=20000",
  );
  await expect(pills(page).locator('[data-pill="status_code"]')).toBeVisible();
  expect((await box(page, "[data-part=filter-pills]")).height).toBeLessThan(48);
  expect(
    await pills(page).evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
  await expectNoSidewaysScroll(page);
});

test("the pills stay on one row", async ({ page }) => {
  await openCards(page, "/orders?f.region.in=gauteng&f.channel.in=web");
  const row = await box(page, "[data-part=filter-pills]");
  expect(row.height).toBeLessThan(48);
  await expectNoSidewaysScroll(page);
});

for (const path of ["/orders", "/localized/af"]) {
  test(`each filter's operator reads whole beside its inputs on ${path}`, async ({
    page,
  }) => {
    await open(page, path);
    const viewport = page.viewportSize()?.width ?? 0;
    await pills(page).locator("[data-part=add-filter-trigger]").click();
    const fields = await attrs(
      page.locator("[data-part=add-filter-menu] [data-add-filter]"),
      "data-add-filter",
    );
    await page.keyboard.press("Escape");
    expect(fields.length).toBeGreaterThan(0);

    for (const field of fields) {
      const panel = await openFilter(page, field);
      const cut = await panel
        .locator('[data-filter$=".op"]')
        .evaluateAll((elements) =>
          elements
            .filter((element) => element.scrollWidth > element.clientWidth + 1)
            .map((element) => element.getAttribute("data-filter")),
        );
      expect(cut, field).toEqual([]);
      expect(
        await panel.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
        field,
      ).toBeLessThanOrEqual(1);
      const shown = await panel.boundingBox();
      expect(shown?.x ?? -1, field).toBeGreaterThanOrEqual(-1);
      expect((shown?.x ?? 0) + (shown?.width ?? 0), field).toBeLessThanOrEqual(
        viewport + 1,
      );
      await closeFilter(page);
    }
  });
}

test("journey 6: a pill's filter fits the screen and applies, and the pill shows unclipped", async ({
  page,
}) => {
  await openCards(page, "/orders");
  const viewport = page.viewportSize()?.width ?? 0;
  const panel = await openFilter(page, "status_code");
  const shown = await box(page, "[data-part=pill-filter]");
  expect(shown.x).toBeGreaterThanOrEqual(-1);
  expect(shown.x + shown.width).toBeLessThanOrEqual(viewport + 1);
  await panel.locator('[data-option="shipped"]').click();
  await expect(page).toHaveURL(/f\.status_code\.in=shipped/);
  await closeFilter(page);
  await expect(filterPanel(page)).toHaveCount(0);
  const pill = pills(page).locator('[data-pill="status_code"]');
  await expect(pill).toHaveText("Status: Shipped");
  const clipped = await pill.evaluate((element) =>
    [element, ...element.querySelectorAll("bdi")].some(
      (node) => node.scrollWidth > node.clientWidth + 1,
    ),
  );
  expect(clipped).toBe(false);
  await expectCount(page, await apiCount("f.status_code.in=shipped"));
  await expectNoSidewaysScroll(page);
});

test("the board snaps one column at a time", async ({ page }) => {
  await open(page, "/orders?view-type=board");
  const columns = page.locator(".fg-board-columns");
  await expect(columns).toBeVisible();
  expect(
    await columns.evaluate(
      (element) => getComputedStyle(element).scrollSnapType,
    ),
  ).toContain("mandatory");
  const viewport = page.viewportSize();
  const column = await box(page, ".fg-board-column");
  expect(column.width).toBeLessThan(viewport?.width ?? 0);
  await expectNoSidewaysScroll(page);
});

for (const path of ["/", "/memory", "/rtl", "/restyled", "/components"]) {
  test(`${path} has no sideways scroll`, async ({ page }) => {
    await open(page, path);
    await expectNoSidewaysScroll(page);
  });
}

for (const path of [
  "/orders",
  "/memory",
  "/editing",
  "/features",
  "/localized/af",
  "/rtl",
  "/restyled",
]) {
  test(`the search placeholder is never cut mid-word on ${path}`, async ({
    page,
  }) => {
    await open(page, path);
    const input = page.locator(
      "[data-part=filter-bar]:visible [data-filter=search]",
    );
    await expect(input).toBeVisible();
    const shown = await input.evaluate((el: HTMLInputElement) => {
      const style = getComputedStyle(el);
      const context = document.createElement("canvas").getContext("2d");
      if (!context) {
        throw new Error("no canvas");
      }
      context.font = style.font;
      return {
        fits: context.measureText(el.placeholder).width <= el.clientWidth,
        ellipsis: style.textOverflow === "ellipsis",
        width: el.clientWidth,
      };
    });
    expect(shown.fits || shown.ellipsis).toBe(true);
    expect(shown.width).toBeGreaterThanOrEqual(56);
    await expect(
      page
        .locator(
          "[data-part=filter-pills]:visible, [data-part=filter-sidebar-trigger]:visible",
        )
        .first(),
    ).toBeVisible();
    expect(
      (await box(page, "[data-part=filter-bar]:visible [data-type=search]"))
        .height,
    ).toBeLessThan(48);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      )
      .toBeLessThanOrEqual(0);
  });
}

async function tabTo(page: Page, selector: string) {
  for (let presses = 0; presses < 80; presses += 1) {
    const there = await page.evaluate(
      (wanted) => document.activeElement?.matches(wanted) ?? false,
      selector,
    );
    if (there) {
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${selector}`);
}

test("journey 6: by keyboard on a phone, Views opens and Large orders applies with its label whole", async ({
  page,
}) => {
  await openCards(page, "/orders");
  const trigger = page.locator("[data-part=saved-views-trigger]");
  await tabTo(page, "[data-part=saved-views-trigger]");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-part=saved-views]")).toBeVisible();
  const large = '[data-preset-view="Large orders"] [data-preset-apply]';
  await tabTo(page, large);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/f\.total\.gte=50000/);
  await expect(page.locator(large)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(large)).toBeFocused();
  await expect(trigger.locator("[data-view-applied]")).toHaveText(
    "Large orders",
  );
  const clipped = await trigger.evaluate(
    (element) => element.scrollWidth > element.clientWidth + 1,
  );
  expect(clipped).toBe(false);
  const box = await trigger.boundingBox();
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(376);
  await expectNoSidewaysScroll(page);
});

test("a phone's table shows the handle on every row, beside the first value, unclipped", async ({
  page,
}) => {
  await open(page, "/orders?sort=rank.asc&view-type=table");
  await expect(page.locator("[data-status=loaded]")).toBeAttached();
  const rows = await page.locator(".fg-row").count();
  expect(rows).toBeGreaterThan(1);
  await expect.poll(async () => (await visibleHandles(page)).length).toBe(rows);
  await expectFirstCellsFit(page);
});

test("journey 6 of the composition: on /storefront, Filters opens the drawer with the sidebar's header, and an added filter's section shows in it", async ({
  page,
}) => {
  await open(page, "/storefront");
  await page.locator('[data-sidebar-toggle="drawer"]').click();
  const drawer = page.locator("[data-part=filter-sidebar]");
  await expect(drawer).toBeVisible();
  await expect(drawer.locator(".fg-sidebar-head")).toContainText("Filters");
  await expect(drawer.locator("[data-sidebar-close]")).toBeVisible();
  await expect(drawer.locator("[data-section]")).toHaveCount(0);
  await drawer.locator("[data-part=sidebar-add]").click();
  await page.locator('[data-add-filter="category"]').click();
  await expect(drawer.locator("[data-section]").first()).toBeVisible();
  const escapes = await drawer.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return [...element.querySelectorAll("bdi")].filter((inner) => {
      const rect = inner.getBoundingClientRect();
      return (
        rect.width > 0 &&
        (rect.left < box.left - 1 || rect.right > box.right + 1)
      );
    }).length;
  });
  expect(escapes).toBe(0);
  await drawer.locator("[data-sidebar-close]").click();
  await expect(drawer).toHaveCount(0);
});

test("journey 4: on a phone, the cards' select all box moves nothing and overlaps nothing", async ({
  page,
}) => {
  await openCards(page, "/orders?f.region.in=gauteng");
  const places = () =>
    page.evaluate(() =>
      [
        "[data-select-all]",
        "[data-part=cards-top]",
        "[data-part=cards-scroller]",
        "[data-select-row]",
      ].map((selector) => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        return rect && [rect.x, rect.y, rect.width, rect.height];
      }),
    );
  const before = await places();
  const selectAll = page.getByRole("checkbox", {
    name: "Select all loaded rows",
  });
  const bar = page.locator("[data-part=cards-selection]");
  await selectAll.click();
  await expect(bar.getByRole("status")).toHaveText("500 selected");
  await expect(bar.locator("[data-select-matching]")).toBeVisible();
  expect(await places()).toEqual(before);
  const overlapping = await page.evaluate(() => {
    const shown = [
      ...document.querySelectorAll(
        ".fg-cards-top button, .fg-cards-top [role=status], [data-part=cards-scroller]",
      ),
    ].filter((el) => getComputedStyle(el).visibility === "visible");
    const boxes = shown.map((el) => el.getBoundingClientRect());
    return boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter(
          (b) =>
            a.right > b.left + 0.5 &&
            b.right > a.left + 0.5 &&
            a.bottom > b.top + 0.5 &&
            b.bottom > a.top + 0.5,
        ),
    ).length;
  });
  expect(overlapping).toBe(0);
  await expectNoSidewaysScroll(page);
  await bar.locator("[data-select-matching]").click();
  await expect(bar.locator("[data-selection=matching]")).toBeVisible();
  expect(await places()).toEqual(before);
});

test("journey 6: a phone opens the orders as cards, and its list shows whole titles with the values beneath", async ({
  page,
}) => {
  await openCards(page, "/orders");
  await expect(cards(page)).toBeVisible();
  await page.getByRole("radio", { name: "List" }).tap();
  const rows = page.locator("[data-part=list] [data-card]");
  await expect(rows.first()).toBeVisible();
  const problems = await rows.evaluateAll((els) =>
    els.flatMap((el) => {
      const title = el.querySelector(".fg-list-title");
      const end = el.querySelector(".fg-list-end");
      if (!title || !end) {
        return ["a row without a title or end values"];
      }
      const cut = title.scrollWidth > title.clientWidth + 1;
      const beneath =
        end.getBoundingClientRect().top >=
        title.getBoundingClientRect().bottom - 0.5;
      return [cut ? "title cut" : "", beneath ? "" : "values beside"].filter(
        Boolean,
      );
    }),
  );
  expect(problems).toEqual([]);
  await expectNoSidewaysScroll(page);
  const places = () =>
    rows.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  const before = await places();
  await rows.first().getByRole("checkbox").tap();
  await expect(page.locator("[data-selection=rows]")).toHaveText("1 selected");
  expect(await places()).toEqual(before);
});
