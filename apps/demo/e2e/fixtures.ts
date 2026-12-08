import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test as base,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

import { isOrdersRead } from "./grid-oracle";

interface Fixtures {
  pageErrors: string[];
  freshContext: BrowserContext;
}

function watchErrors(page: Page, errors: string[]): void {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // A refused request is the server doing its job; the browser still logs the status.
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource")
    ) {
      errors.push(message.text());
    }
  });
}

export const test = base.extend<Fixtures>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      watchErrors(page, errors);
      await use(errors);
      expect(errors, "browser errors").toEqual([]);
    },
    { auto: true },
  ],
  freshContext: [
    async ({ browser }, use) => {
      const context = await browser.newContext();
      const errors: string[] = [];
      context.on("page", (page) => watchErrors(page, errors));
      await use(context);
      await context.close();
      expect(errors, "browser errors").toEqual([]);
    },
    { scope: "test" },
  ],
});

export { expect };
export {
  apiCount,
  apiGroups,
  apiRows,
  isOrdersRead,
  ORDERS_ROWS_PATH,
} from "./grid-oracle";

// A filter too slow for the database comes back as PostgREST answers a cancelled statement.
export async function timeOutFilter(page: Page, column: string) {
  await page.route(
    (url) =>
      isOrdersRead(url.href) &&
      decodeURIComponent(url.search).includes(`${column}.`),
    (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          code: "57014",
          message: "canceling statement due to statement timeout",
          details: null,
          hint: null,
        }),
      }),
  );
}

export const bar = (page: Page) => page.locator("[data-part=filter-bar]");
export const countValue = (page: Page) => page.locator("[data-count]");
export const total = (page: Page) =>
  page.locator("[data-part=total], [data-part=grid-totals]");
export const loaded = (page: Page) => page.locator("[data-status=loaded]");
export const scroller = (page: Page) =>
  page.locator("[data-part=grid-scroller]");

export async function scrollToEnd(page: Page) {
  await page.mouse.move(700, 500);
  for (let step = 0; step < 6; step += 1) {
    await page.mouse.wheel(0, 2000);
  }
}

export async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("[data-skeleton]")).toHaveCount(0);
}

export async function openGrid(page: Page, path: string) {
  await open(page, path);
  await expect(loaded(page)).toBeVisible();
}

export const pills = (page: Page) => page.locator("[data-part=filter-pills]");
export const filterPanel = (page: Page) =>
  page.locator("[data-part=pill-filter]");
export const sortButton = (page: Page) =>
  page.locator("[data-part=sort-button]");
export const groupButton = (page: Page) =>
  page.locator("[data-part=group-button]");

// A pinned filter opens from its pill, and a hidden one is added from "+ Add filter", which opens its pill.
export async function openFilter(page: Page, field: string): Promise<Locator> {
  const pill = pills(page).locator(`[data-pill="${field}"]`);
  if ((await pill.count()) > 0) {
    await pill.click();
  } else {
    await pills(page).locator("[data-part=add-filter-trigger]").click();
    await page.locator(`[data-add-filter="${field}"]`).click();
  }
  await expect(filterPanel(page)).toBeVisible();
  return filterPanel(page);
}

export async function closeFilter(page: Page) {
  await page.keyboard.press("Escape");
  await expect(filterPanel(page)).toHaveCount(0);
}

export async function pick(page: Page, field: string, ...options: string[]) {
  const panel = await openFilter(page, field);
  for (const option of options) {
    await panel.locator(`[data-option="${option}"]`).click();
    await expect(page).toHaveURL(new RegExp(`f\\.${field}\\.in=${option}`));
  }
  await closeFilter(page);
}

export async function chooseOp(page: Page, field: string, op: string) {
  await filterPanel(page).locator(`[data-filter="${field}.op"]`).click();
  await page.locator(`[data-part=op-menu] [data-option="${op}"]`).click();
}

export async function search(page: Page, text: string) {
  const input = bar(page).locator("[data-filter=search]");
  await input.fill(text);
  await input.press("Enter");
}

export function digits(text: string): number {
  return Number(text.replace(/\D/g, ""));
}

export async function expectCount(page: Page, count: number) {
  await expect(countValue(page)).toHaveAttribute("data-count", String(count));
}

export async function texts(locator: Locator): Promise<string[]> {
  return (await locator.allTextContents()).map((text) => text.trim());
}

export async function attrs(locator: Locator, name: string): Promise<string[]> {
  return locator.evaluateAll(
    (elements, attribute) =>
      elements.map((element) => element.getAttribute(attribute) ?? ""),
    name,
  );
}

export async function urlPath(page: Page): Promise<string> {
  const url = new URL(page.url());
  return url.pathname + url.search;
}

export async function width(page: Page, selector: string): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => Math.round(element.getBoundingClientRect().width));
}

export async function expectWidth(page: Page, field: string, px: number) {
  await expect.poll(() => width(page, `[data-header="${field}"]`)).toBe(px);
}

export async function headers(page: Page, n = 8): Promise<string> {
  return (await attrs(page.locator("[data-header]"), "data-header"))
    .slice(0, n)
    .join(",");
}

export async function center(
  locator: Locator,
): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error("element has no box");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function dragBy(
  page: Page,
  locator: Locator,
  dx: number,
  options: { hold?: boolean } = {},
) {
  const { x, y } = await center(locator);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 6 });
  if (!options.hold) {
    await page.mouse.up();
  }
}

export async function dragTo(page: Page, from: Locator, to: Locator) {
  const a = await center(from);
  const b = await center(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

export async function pressTimes(page: Page, key: string, times: number) {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key);
  }
}

export async function rowGaps(
  page: Page,
): Promise<{ rows: number; gaps: number; heights: number[] }> {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll("[data-row]")]
      .map((element) => element.getBoundingClientRect())
      .sort((a, b) => a.top - b.top);
    let gaps = 0;
    for (let i = 1; i < rows.length; i++) {
      if (Math.abs(rows[i].top - rows[i - 1].bottom) > 1) {
        gaps++;
      }
    }
    return {
      rows: rows.length,
      gaps,
      heights: rows.map((row) => Math.round(row.height)),
    };
  });
}

interface UrlWrite {
  method: string;
  from: string;
  to: string;
  at: number;
}

// A Data API count is a HEAD and a total or group selects an aggregate, so only a GET of plain columns counts as a rows read.
// Next may replace an entry with the same URL, so only a push or a replace that moves the URL counts as a write.
export async function watchUrl(page: Page, rowsPath: string) {
  const rows: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    const aggregate = url.searchParams.get("select")?.includes("()") ?? false;
    if (url.pathname === rowsPath && request.method() === "GET" && !aggregate) {
      rows.push(decodeURIComponent(url.search));
    }
  });
  await page.evaluate(() => {
    const writes: UrlWrite[] = [];
    for (const method of ["pushState", "replaceState"] as const) {
      const original = history[method].bind(history);
      history[method] = (...args: Parameters<History["pushState"]>) => {
        const from = location.search;
        original(...args);
        writes.push({
          method,
          from,
          to: location.search,
          at: performance.now(),
        });
      };
    }
    Object.assign(window, { qgWrites: writes });
  });
  return {
    rows,
    changes: () =>
      page.evaluate(() =>
        (window as unknown as { qgWrites: UrlWrite[] }).qgWrites.filter(
          (write) => write.method === "pushState" || write.from !== write.to,
        ),
      ),
  };
}

const BLOCKING_IMPACTS = new Set(["serious", "critical"]);

export async function expectAccessible(page: Page, include?: string) {
  const builder = new AxeBuilder({ page });
  if (include) {
    builder.include(include);
  }
  const { violations } = await builder.analyze();
  const blocking = violations
    .filter((violation) => BLOCKING_IMPACTS.has(violation.impact ?? ""))
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    }));
  expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

export async function markSamePage(page: Page) {
  await page.evaluate(() => Object.assign(window, { qgSamePage: true }));
}

export async function isSamePage(page: Page): Promise<boolean> {
  return page.evaluate(() => "qgSamePage" in window);
}

export const visibleHandles = (page: Page) =>
  page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>("[data-reorder-handle]"),
    ).flatMap((handle) =>
      getComputedStyle(handle).opacity === "0"
        ? []
        : [
            {
              row: handle.closest<HTMLElement>("[data-row]")?.dataset.row,
              col: handle.closest<HTMLElement>("[data-col]")?.dataset.col,
              moving: handle.hasAttribute("data-moving"),
            },
          ],
    ),
  );

// Every rendered first cell holds its handle and then its value side by side, inside the cell, the value cut only by its ellipsis.
export async function expectFirstCellsFit(page: Page) {
  const problems = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(".qg-row .qg-cell[data-col='0']"),
    ).flatMap((cell) => {
      const handle = cell.querySelector<HTMLElement>("[data-reorder-handle]");
      const value = cell.querySelector<HTMLElement>(".qg-cell-value");
      if (!handle || !value) {
        return [
          `row ${cell.closest<HTMLElement>("[data-row]")?.dataset.row}: no handle or value`,
        ];
      }
      const c = cell.getBoundingClientRect();
      const h = handle.getBoundingClientRect();
      const v = value.getBoundingClientRect();
      const inside = (r: DOMRect) =>
        r.left >= c.left - 0.5 &&
        r.right <= c.right + 0.5 &&
        r.top >= c.top - 0.5 &&
        r.bottom <= c.bottom + 0.5;
      const cut =
        value.scrollWidth > value.clientWidth + 1 &&
        getComputedStyle(value).textOverflow !== "ellipsis";
      return [
        inside(h) ? null : "handle outside its cell",
        inside(v) ? null : "value outside its cell",
        v.left >= h.right - 0.5 ? null : "value overlaps the handle",
        cut ? "value cut without an ellipsis" : null,
      ].flatMap((problem) => (problem ? [problem] : []));
    }),
  );
  expect(problems).toEqual([]);
}
