import type { Page } from "@playwright/test";

import { STOREFRONT_PAGE_SIZE as PAGE } from "../src/core/storefront/storefront-grid-def";
import { expect, loaded, test } from "./fixtures";

const items = "[data-part=paged-items] > li";
const titles = `${items} .qg-card-title`;
const loadMore = "[data-load-more]";

test.describe("without script", () => {
  test.use({ javaScriptEnabled: false });

  test("the first page is in the HTML, and the next link opens the page after it", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(page.locator(items)).toHaveCount(PAGE);
    const last = await page.locator(titles).last().textContent();
    const next = page.locator(`a${loadMore}[rel=next]`);
    await expect(next).toHaveText("Load more");
    await next.click();
    await expect(page).toHaveURL(/\/storefront\?cursor=/);
    await expect(page.locator(items)).toHaveCount(PAGE);
    const first = await page.locator(titles).first().textContent();
    expect(
      [last, first].sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual([last, first]);
    expect(first).not.toBe(last);
  });
});

async function addSidebarFilter(page: Page, field: string) {
  await page.locator("[data-part=sidebar-add]:visible").click();
  await page.locator(`[data-add-filter="${field}"]`).click();
}

function recordRequests(page: import("@playwright/test").Page): string[] {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  return requests;
}

function recordServerActions(page: import("@playwright/test").Page): string[] {
  const actions: string[] = [];
  page.on("request", (request) => {
    if (request.headers()["next-action"] !== undefined) {
      actions.push(request.url());
    }
  });
  return actions;
}

function listStorefrontReads(requests: string[]): string[] {
  return requests
    .map((request) => new URL(request).pathname)
    .filter((path) => path.startsWith("/api/storefront/"));
}

function listDataApiRequests(
  page: import("@playwright/test").Page,
  requests: string[],
): string[] {
  const origin = new URL(page.url()).origin;
  return requests.filter((request) => {
    const url = new URL(request);
    return (
      (url.protocol.startsWith("http") && url.origin !== origin) ||
      url.pathname === "/api/data-token"
    );
  });
}

const ROWS_PATH = "/api/storefront/rows";

function isRowsRead(url: string): boolean {
  return new URL(url).pathname === ROWS_PATH;
}

async function scrollToEnd(page: import("@playwright/test").Page) {
  await page.mouse.move(700, 500);
  for (let step = 0; step < 6; step += 1) {
    await page.mouse.wheel(0, 2000);
  }
}

async function expectStatusAgrees(page: import("@playwright/test").Page) {
  const shown = await page.locator(items).count();
  const pages = Math.ceil(shown / PAGE);
  await expect(loaded(page)).toHaveText(
    `${shown} rows loaded in ${pages} keyset ${pages === 1 ? "page" : "pages"}`,
  );
}

test("with script, scrolling the wheel to the bottom appends the next page from the GET route, with no click, server action or Data API request", async ({
  page,
}) => {
  const requests = recordRequests(page);
  const actions = recordServerActions(page);
  await page.goto("/storefront");
  await page.waitForLoadState("networkidle");
  await expect(page.locator(items)).toHaveCount(PAGE);
  await expect(loaded(page)).toHaveText("48 rows loaded in 1 keyset page");
  expect(requests.filter(isRowsRead)).toEqual([]);
  const reads = page.waitForRequest(
    (request) => request.method() === "GET" && isRowsRead(request.url()),
  );
  await scrollToEnd(page);
  await expect(page.locator(items).nth(PAGE)).toBeAttached();
  expect(new URL((await reads).url()).searchParams.get("cursor")).toBeTruthy();
  await page.waitForLoadState("networkidle");
  expect((await page.locator(items).count()) % PAGE).toBe(0);
  await expectStatusAgrees(page);
  await expect(page).toHaveURL(/\/storefront$/);
  expect(listStorefrontReads(requests)).toContain("/api/storefront/rows");
  expect(actions).toEqual([]);
  expect(listDataApiRequests(page, requests)).toEqual([]);
});

test("pressing End again and again appends every page until the Load more link goes", async ({
  page,
}) => {
  await page.goto("/storefront");
  await expect(page.locator(items)).toHaveCount(PAGE);
  await page.getByRole("heading", { level: 1 }).click();
  await expect
    .poll(
      async () => {
        await page.keyboard.press("End");
        return page.locator(loadMore).count();
      },
      { timeout: 30_000 },
    )
    .toBe(0);
  await expect(page.locator(items)).toHaveCount(5 * PAGE);
  await expectStatusAgrees(page);
});

test("two categories restart the list at their first page, and scrolling appends their pages only, through the GET route", async ({
  page,
}) => {
  const requests = recordRequests(page);
  const actions = recordServerActions(page);
  await page.goto("/storefront");
  await expect(page.locator(items)).toHaveCount(PAGE);
  await addSidebarFilter(page, "category");
  const option = (value: string) =>
    page.locator(
      `[data-part=filter-sidebar] [data-filter="category"] [data-option="${value}"]`,
    );
  await option("lighting").click();
  await expect(option("lighting")).toHaveAttribute("aria-selected", "true");
  await option("kitchen").click();
  await expect(option("kitchen")).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/f.category.in=/);
  await expect(loaded(page)).toHaveText(/ 1 keyset page$/);
  await expect(page.locator(items)).toHaveCount(PAGE);
  await scrollToEnd(page);
  await expect(page.locator(items)).toHaveCount(2 * PAGE);
  await expect(page.locator(loadMore)).toHaveCount(0);
  const badges = await page
    .locator(`${items} .qg-badge`)
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-value")),
    );
  expect(new Set(badges)).toEqual(new Set(["lighting", "kitchen"]));
  await expectStatusAgrees(page);
  expect(new Set(listStorefrontReads(requests))).toEqual(
    new Set(["/api/storefront/rows"]),
  );
  expect(actions).toEqual([]);
  expect(listDataApiRequests(page, requests)).toEqual([]);
});

test("a failed page loads nothing more on its own, and clicking Load more asks for it again", async ({
  page,
}) => {
  let fail = true;
  const reads: string[] = [];
  await page.route(`**${ROWS_PATH}**`, async (route) => {
    reads.push(route.request().url());
    if (fail) {
      await route.fulfill({ status: 500, body: "{}" });
      return;
    }
    await route.continue();
  });
  await page.goto("/storefront");
  await expect(page.locator(items)).toHaveCount(PAGE);
  await scrollToEnd(page);
  await expect(page.locator("[data-feed-state=error]")).toBeVisible();
  expect(reads).toHaveLength(1);
  await page.mouse.wheel(0, -1500);
  await scrollToEnd(page);
  await page.waitForLoadState("networkidle");
  expect(reads).toHaveLength(1);
  fail = false;
  const more = page.getByRole("link", { name: "Load more" });
  await more.click();
  await expect(page.locator(items).nth(PAGE)).toBeAttached();
  await expect(page.locator("[data-feed-state=error]")).toHaveCount(0);
  await expectStatusAgrees(page);
  expect(reads.length).toBeGreaterThanOrEqual(2);
});

test.describe("at 1600 by 900 without script", () => {
  test.use({
    javaScriptEnabled: false,
    viewport: { width: 1600, height: 900 },
  });

  test("the server's first page reaches past the bottom of the screen", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(page.locator(items)).toHaveCount(PAGE);
    const [last] = (await listBoxes(page, items)).slice(-1);
    expect(last.y + last.height).toBeGreaterThan(900);
  });
});

test.describe("at 1600 by 2400", () => {
  test.use({ viewport: { width: 1600, height: 2400 } });

  test("pages load one at a time until the cards pass the bottom of the screen, then stop", async ({
    page,
  }) => {
    const requests = recordRequests(page);
    const reads = () => requests.filter(isRowsRead);
    await page.goto("/storefront");
    await expect.poll(() => reads().length).toBeGreaterThanOrEqual(1);
    await page.waitForLoadState("networkidle");
    const shown = await page.locator(items).count();
    expect(shown).toBe(PAGE * (1 + reads().length));
    expect(
      new Set(reads().map((url) => new URL(url).searchParams.get("cursor")))
        .size,
    ).toBe(reads().length);
    const [last] = (await listBoxes(page, items)).slice(-1);
    expect(last.y + last.height).toBeGreaterThan(2400);
    await expectStatusAgrees(page);
  });
});

test.describe("at phone width", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("Tab reaches the Load more link, which reads as a link, and the next page appends", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(page.locator(items)).toHaveCount(PAGE);
    const more = page.getByRole("link", { name: "Load more" });
    for (let step = 0; step < 60; step += 1) {
      await page.keyboard.press("Tab");
      if (
        await more.evaluate((element) => element === document.activeElement)
      ) {
        break;
      }
    }
    await expect(more).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator(items).nth(PAGE)).toBeAttached();
    await page.waitForLoadState("networkidle");
    await expectStatusAgrees(page);
  });
});

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

async function listBoxes(
  page: import("@playwright/test").Page,
  selector: string,
): Promise<Box[]> {
  return page
    .locator(selector)
    .evaluateAll((elements) =>
      elements.map(
        (element) => element.getBoundingClientRect().toJSON() as Box,
      ),
    );
}

for (const size of [
  { width: 375, height: 812 },
  { width: 800, height: 900 },
  { width: 1280, height: 900 },
]) {
  test.describe(`at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test("every category and the heading show whole, the sidebar sits beside the products or opens as a drawer, and nothing covers a card", async ({
      page,
    }) => {
      await page.goto("/storefront");
      await expect(page.locator(items)).toHaveCount(PAGE);
      const viewport = page.viewportSize() ?? size;
      const sidebar = page.locator("[data-part=filter-sidebar]");
      if (viewport.width < 768) {
        await expect(sidebar).toBeHidden();
        await page
          .locator("[data-part=filter-sidebar-trigger]:visible")
          .click();
        await expect
          .poll(async () => Math.round((await sidebar.boundingBox())?.x ?? -1))
          .toBe(0);
      } else {
        const [aside] = await listBoxes(page, "[data-part=filter-sidebar]");
        const [list] = await listBoxes(page, "[data-part=paged-items]");
        expect(aside.x + aside.width).toBeLessThanOrEqual(list.x + 0.5);
      }
      await addSidebarFilter(page, "category");
      const [panel] = await listBoxes(page, "[data-part=filter-sidebar]");
      const options = sidebar.locator('[data-filter="category"] [data-option]');
      await expect(options.first()).toBeVisible();
      for (const option of await options.evaluateAll((elements) =>
        elements.map((element) => ({
          box: element.getBoundingClientRect().toJSON() as Box,
          clipped: element.scrollWidth > element.clientWidth + 1,
        })),
      )) {
        expect(option.clipped).toBe(false);
        expect(option.box.x).toBeGreaterThanOrEqual(panel.x - 0.5);
        expect(option.box.x + option.box.width).toBeLessThanOrEqual(
          Math.min(panel.x + panel.width, viewport.width) + 0.5,
        );
      }
      if (viewport.width < 768) {
        await page.locator("[data-sidebar-close]").click();
        await expect(sidebar).toBeHidden();
      }
      const heading = page.getByRole("heading", { level: 1 });
      await expect(heading).toHaveText("Storefront");
      const [title] = await listBoxes(page, "h1");
      expect(title.x + title.width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(
        await heading.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      const cards = await listBoxes(page, items);
      for (const brand of await listBoxes(
        page,
        ".workspace-foot [data-brand=by-kikstart]",
      )) {
        expect(cards.filter((card) => overlaps(card, brand))).toEqual([]);
      }
    });
  });
}

test.describe("the filter sidebar", () => {
  const sidebar = "[data-part=filter-sidebar]";
  const trigger = "[data-part=filter-sidebar-trigger]:visible";

  test("journey 5: Kitchen and the price slider filter the list, the sidebar pushes it over, and a reload keeps the sidebar as it was", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(page.locator(sidebar)).toBeVisible();
    const aside = await page.locator(sidebar).boundingBox();
    const content = await page.locator(".qg-sidebar-content").boundingBox();
    expect(content!.x).toBeGreaterThanOrEqual(aside!.x + aside!.width);
    await addSidebarFilter(page, "category");
    await page
      .locator('[data-filter="category"] [data-option="kitchen"]')
      .click();
    await expect(page).toHaveURL(/f\.category\.in=kitchen/);
    await expect(page.locator(`${items} .qg-badge`).first()).toHaveText(
      "Kitchen",
    );
    await addSidebarFilter(page, "price");
    await page.locator('[data-filter="price.max"]').click();
    await page.keyboard.press("PageDown");
    await page.keyboard.press("PageDown");
    await expect(page).toHaveURL(/f\.price\.between=\.\.\d+/);
    await expect(page.locator(`${trigger} [data-sidebar-active]`)).toHaveText(
      "2",
    );
    await page.reload();
    await expect(page.locator(sidebar)).toBeVisible();
    await page.locator(trigger).click();
    await expect(page.locator(sidebar)).toBeHidden();
    await page.reload();
    await expect(page.locator(trigger)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(page.locator(sidebar)).toBeHidden();
    await page.locator(trigger).click();
    await expect(page.locator(sidebar)).toBeVisible();
  });

  test("a section collapses, and its ✕ clears its filter", async ({ page }) => {
    await page.goto("/storefront?f.category.in=kitchen");
    const section = page.locator('[data-section="category"]');
    await section.locator("[data-section-toggle]").click();
    await expect(section.locator('[data-filter="category"]')).toBeHidden();
    await section.locator("[data-section-toggle]").click();
    await expect(section.locator('[data-filter="category"]')).toBeVisible();
    await section.locator('[data-section-clear="category"]').click();
    await expect(page).not.toHaveURL(/f\.category/);
  });

  test("the in-stock switch filters on true, and the active pills read the filters beside the list", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await addSidebarFilter(page, "in_stock");
    await page.locator('[data-filter="in_stock"]').click();
    await expect(page).toHaveURL(/f\.in_stock\.in=true/);
    await expect(
      page.locator('[data-part=filter-pills] [data-pill="in_stock"]'),
    ).toHaveText("In stock only: Yes");
    await expect(page.locator("[data-part=sort-button]")).toHaveText(
      /Sort: Product, A to Z/,
    );
  });

  test.describe("at phone width", () => {
    test.use({ viewport: { width: 375, height: 760 } });

    test("the sidebar is a drawer from the start edge", async ({ page }) => {
      await page.goto("/storefront");
      await expect(page.locator(sidebar)).toBeHidden();
      await page.locator(trigger).click();
      const drawer = page.locator(sidebar);
      await expect(drawer).toBeVisible();
      await expect
        .poll(async () => Math.round((await drawer.boundingBox())?.x ?? -1))
        .toBe(0);
      await page.locator("[data-sidebar-close]").click();
      await expect(drawer).toBeHidden();
    });

    test("the drawer's Category list shows every value and fills its section", async ({
      page,
    }) => {
      await page.goto("/storefront");
      await page.locator(trigger).click();
      await addSidebarFilter(page, "category");
      const section = page.locator(`${sidebar} [data-section="category"]`);
      const values = section.locator('[role="option"]');
      await expect(values).toHaveCount(5);
      const list = await section.locator('[role="listbox"]').boundingBox();
      const body = await section
        .locator(".qg-sidebar-section-panel")
        .boundingBox();
      expect(Math.abs((list?.width ?? 0) - (body?.width ?? 0))).toBeLessThan(2);
    });
  });
});

test.describe("the sidebar without script", () => {
  test.use({ javaScriptEnabled: false });

  test("the first page renders beside an open sidebar, which shows an active filter's section", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(
      page.locator("[data-part=filter-sidebar-trigger]:visible"),
    ).toHaveText("Filters");
    await expect(page.locator("[data-part=sort-button]")).toHaveText(
      /Sort: Product, A to Z/,
    );
    await expect(page.locator("[data-part=filter-sidebar]")).toBeVisible();
    await expect(page.locator("[data-part=sidebar-add]")).toBeVisible();
    await expect(page.locator('[data-filter="category"]')).toHaveCount(0);
    await expect(page.locator(items)).toHaveCount(PAGE);
    await page.goto("/storefront?f.category.in=kitchen");
    await expect(page.locator('[data-filter="category"]')).toBeVisible();
  });
});

test.describe("the sidebar without script at phone width", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } });

  test("the Filters and Sort buttons are in the first page, and the sidebar waits behind the button", async ({
    page,
  }) => {
    await page.goto("/storefront?f.category.in=kitchen");
    await expect(
      page.locator("[data-part=filter-sidebar-trigger]:visible"),
    ).toHaveText(/^Filters\s*1$/);
    await expect(page.locator("[data-part=sort-button]")).toBeVisible();
    await expect(page.locator("[data-part=filter-sidebar]")).toBeHidden();
    await expect(page.locator(items)).toHaveCount(PAGE);
  });
});

for (const size of [
  { width: 375, height: 812 },
  { width: 1280, height: 900 },
]) {
  test.describe(`hydration at ${size.width} px`, () => {
    test.use({ viewport: size });

    test("the toolbar's buttons are the server's own, in the same place, once the page runs", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
          const shown = [
            ...document.querySelectorAll<HTMLElement>(
              "[data-part=filter-sidebar-trigger], [data-part=sort-button]",
            ),
          ].filter((element) => element.offsetParent !== null);
          Object.assign(window, {
            qgToolbar: shown.map((element) => ({
              element,
              box: element.getBoundingClientRect().toJSON(),
            })),
          });
        });
      });
      await page.goto("/storefront?f.category.in=kitchen");
      await expect(page.locator(items)).toHaveCount(PAGE);
      await page.waitForLoadState("networkidle");
      const after = await page.evaluate(() =>
        (
          window as unknown as {
            qgToolbar: { element: HTMLElement; box: DOMRect }[];
          }
        ).qgToolbar.map(({ element, box }) => {
          const now = element.getBoundingClientRect();
          return {
            part: element.dataset.part,
            connected: element.isConnected,
            shown: element.offsetParent !== null,
            moved:
              Math.abs(now.x - box.x) > 0.5 || Math.abs(now.y - box.y) > 0.5,
          };
        }),
      );
      expect(after.map((button) => button.part).sort()).toEqual([
        "filter-sidebar-trigger",
        "sort-button",
      ]);
      for (const button of after) {
        expect(button).toEqual({
          part: button.part,
          connected: true,
          shown: true,
          moved: false,
        });
      }
    });
  });
}
