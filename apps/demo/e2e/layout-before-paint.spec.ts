import type { Page } from "@playwright/test";

import { dragBy, dragTo, expect, loaded, openGrid, test } from "./fixtures";

interface Watch {
  samples: string[];
  shifts: string[];
}

interface Sample {
  headers: [string, number, number][];
  sidebar: number;
  panel: number;
}

const SETTLE_MS = 3000;

// Every frame and every DOM change from the first byte records where the header cells, the sidebar and the row panel sit, and every layout shift of a grid node.
function watchLayout() {
  const samples: string[] = [];
  const shifts: string[] = [];
  const width = (selector: string) => {
    const element = document.querySelector(selector);
    return element ? Math.round(element.getBoundingClientRect().width) : 0;
  };
  const read = () => {
    const row = document.querySelector("[data-part=grid-header]");
    const origin = row?.getBoundingClientRect().left ?? 0;
    const cells = row ? row.querySelectorAll<HTMLElement>("[data-header]") : [];
    const headers = Array.from(cells)
      .flatMap((cell) => {
        const box = cell.getBoundingClientRect();
        return box.width > 0
          ? [
              [
                cell.dataset.header,
                Math.round(box.left - origin),
                Math.round(box.width),
              ],
            ]
          : [];
      })
      .sort((a, b) => (a[1] as number) - (b[1] as number));
    const started = Array.from(
      document.querySelectorAll(
        ".fg-sidebar-content, .fg-row-panel-layout, [data-part=grid-header] [data-header]",
      ),
    ).some((element) => element.getClientRects().length > 0);
    // While the HTML still streams in, a grid can stand half parsed or in a hidden Suspense template; neither is a frame.
    if (!started || (row && headers.length === 0)) {
      return null;
    }
    return JSON.stringify({
      headers,
      sidebar: width("aside.fg-sidebar"),
      panel: width(".fg-row-panel"),
    });
  };
  const take = () => {
    const sample = read();
    if (sample && samples[samples.length - 1] !== sample) {
      samples.push(sample);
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
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & {
      sources?: {
        node?: Node | null;
        previousRect: DOMRectReadOnly;
        currentRect: DOMRectReadOnly;
      }[];
    })[]) {
      for (const source of entry.sources ?? []) {
        const node = source.node;
        const element =
          node instanceof Element ? node : (node?.parentElement ?? null);
        const owner = element?.closest(
          ".fg-header-row, .fg-rows, .fg-totals, .fg-sidebar, .fg-row-panel",
        );
        if (owner) {
          const { previousRect: a, currentRect: b } = source;
          shifts.push(
            `${owner.className} ${element?.className}: ${a.x},${a.y} ${a.width}x${a.height} -> ${b.x},${b.y} ${b.width}x${b.height}`,
          );
        }
      }
    }
  }).observe({ type: "layout-shift", buffered: true });
  (window as unknown as { layoutWatch: Watch }).layoutWatch = {
    samples,
    shifts,
  };
}

async function readWatch(
  page: Page,
): Promise<{ samples: Sample[]; shifts: string[] }> {
  await page.waitForTimeout(SETTLE_MS);
  const watch = await page.evaluate(
    () => (window as unknown as { layoutWatch: Watch }).layoutWatch,
  );
  return {
    samples: watch.samples.map((sample) => JSON.parse(sample) as Sample),
    shifts: watch.shifts,
  };
}

async function expectStill(page: Page): Promise<Sample> {
  const { samples, shifts } = await readWatch(page);
  expect(samples.length, "the grid painted").toBeGreaterThan(0);
  const last = samples[samples.length - 1];
  expect(samples, "every frame matches the settled layout").toEqual(
    samples.map(() => last),
  );
  expect(shifts, "no grid node shifted").toEqual([]);
  return last;
}

function keys(sample: Sample): string[] {
  return sample.headers.map(([key]) => key);
}

function widthOf(sample: Sample, key: string): number {
  return sample.headers.find(([name]) => name === key)?.[2] ?? 0;
}

// Seeds a grid's stored layout as an older visit left it, then lets one load turn it into the styles the script paints from.
async function save(page: Page, entries: Record<string, unknown>) {
  const styles = `${Object.keys(entries)[0].split(":").slice(0, 2).join(":")}:styles`;
  await page.evaluate(
    ({ values, key }) => {
      for (const [name, value] of Object.entries(values)) {
        localStorage.setItem(name, JSON.stringify(value));
      }
      localStorage.removeItem(key);
    },
    { values: entries, key: styles },
  );
  await page.reload();
  await expect.poll(() => stored(page, styles)).not.toBe("");
}

async function pickTable(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem(
      "filter-grid-demo:/memory:layout",
      JSON.stringify("table"),
    ),
  );
}

const MEMORY_COLUMNS = [
  { key: "number" },
  { key: "title", width: 390, pinned: true },
  { key: "assignee" },
  { key: "status" },
  { key: "team", visible: false },
];

const ORDERS_COLUMNS = [
  { key: "order_number" },
  { key: "created_at" },
  { key: "customer_name" },
  { key: "total" },
  { key: "status_code" },
];

async function firstRowKey(page: Page): Promise<string> {
  await page.locator("[data-row-open]").first().click();
  await expect(page).toHaveURL(/[?&]row=[0-9a-f-]{36}/);
  return new URL(page.url()).searchParams.get("row") ?? "";
}

const SIZES = [
  { width: 1500, height: 900 },
  { width: 800, height: 900 },
  { width: 375, height: 812 },
];

for (const viewport of SIZES) {
  test.describe(`at ${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport });

    test("a hard reload of /memory paints the saved columns from the first frame", async ({
      page,
    }) => {
      await page.addInitScript(watchLayout);
      await pickTable(page);
      await openGrid(page, "/memory");
      await save(page, { "filter-grid:tasks:columns": MEMORY_COLUMNS });
      await page.reload();
      const settled = await expectStill(page);
      expect(keys(settled)).not.toContain("team");
      expect(keys(settled).slice(0, 2)).toEqual(["number", "title"]);
      expect(widthOf(settled, "title")).toBe(390);
      expect(keys(settled).indexOf("assignee")).toBeLessThan(
        keys(settled).indexOf("status"),
      );
    });

    test("with nothing saved, /memory and /orders paint once and stay", async ({
      page,
    }) => {
      await page.addInitScript(watchLayout);
      await pickTable(page);
      // On a phone the orders page switches to its card list once it knows the width, which this check does not cover.
      const paths = viewport.width < 768 ? ["/memory"] : ["/memory", "/orders"];
      for (const path of paths) {
        await openGrid(page, path);
        await page.evaluate(() => document.fonts.ready);
        await page.reload();
        await expectStill(page);
      }
    });
  });
}

test("a hard reload of /orders paints the saved order, and an opened row's panel only ever at its saved width", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  await openGrid(page, "/orders");
  const row = await firstRowKey(page);
  await save(page, {
    "filter-grid:orders:columns": ORDERS_COLUMNS,
    "filter-grid:orders:row-panel": { width: 560, expanded: false },
  });
  await page.goto(`/orders?row=${row}`);
  const { samples, shifts } = await readWatch(page);
  const panels = samples.filter((sample) => sample.panel > 0);
  expect(panels.length).toBeGreaterThan(0);
  expect(panels.map((sample) => sample.panel)).toEqual(panels.map(() => 560));
  const orders = samples.map((sample) => keys(sample).slice(0, 5).join(","));
  expect(orders).toEqual(
    samples.map(() => ORDERS_COLUMNS.map((column) => column.key).join(",")),
  );
  expect(shifts.filter((shift) => !shift.startsWith("fg-row-panel"))).toEqual(
    [],
  );
});

for (const open of [false, true]) {
  test(`a saved ${open ? "open" : "closed"} sidebar paints so from the first frame, inside a streamed part`, async ({
    page,
  }) => {
    await page.addInitScript(watchLayout);
    await page.goto("/parts/sidebar");
    await expect(page.locator("[data-skeleton]")).toHaveCount(0);
    await save(page, { "filter-grid:orders:sidebar": open });
    await page.reload();
    const settled = await expectStill(page);
    expect(settled.sidebar > 0).toBe(open);
  });
}

test("after Reset columns the defaults paint from the first frame", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  await openGrid(page, "/orders");
  await save(page, { "filter-grid:orders:columns": ORDERS_COLUMNS });
  await page.reload();
  await expect(loaded(page)).toBeAttached();
  await page.locator("[data-part=columns-menu-trigger]").click();
  await page.locator("[data-columns-reset]").click();
  await page.keyboard.press("Escape");
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("filter-grid:orders:columns")),
    )
    .toMatch(/"key":"created_at".*"key":"status_code".*"key":"customer_name"/);
  await page.reload();
  const reset = await expectStill(page);
  expect(keys(reset).slice(0, 5)).toEqual([
    "order_number",
    "created_at",
    "status_code",
    "customer_name",
    "total",
  ]);
});

test("a client-side navigation to /memory shows the saved columns on arrival", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  await openGrid(page, "/memory");
  await save(page, { "filter-grid:tasks:columns": MEMORY_COLUMNS });
  await page.goto("/");
  await page.evaluate(() => {
    (window as unknown as { layoutWatch: Watch }).layoutWatch.samples.length =
      0;
  });
  await page.locator('a[href="/memory"]').first().click();
  await expect(page).toHaveURL(/\/memory$/);
  const settled = await expectStill(page);
  expect(keys(settled).slice(0, 2)).toEqual(["number", "title"]);
  expect(keys(settled)).not.toContain("team");
  expect(widthOf(settled, "title")).toBe(390);
});

test("the pages stay prerendered and the script runs before the grid", async ({
  page,
  request,
}) => {
  const memory = await request.get("/memory");
  expect(memory.headers()["x-nextjs-cache"]).toBe("HIT");
  for (const path of ["/memory", "/orders", "/orders?f.status_code.in=paid"]) {
    const response = await request.get(path);
    expect(response.headers()["x-nextjs-prerender"]).toBeTruthy();
    const html = await response.text();
    const script = html.indexOf('":styles"');
    expect(script).toBeGreaterThan(0);
    expect(script).toBeLessThan(html.indexOf('data-part="grid-header"'));
    expect(html.split('":styles"')).toHaveLength(2);
  }
  await openGrid(page, "/memory");
  expect(
    await page
      .locator("script")
      .evaluateAll(
        (scripts) =>
          scripts.filter((script) => script.textContent?.includes('":styles"'))
            .length,
      ),
  ).toBe(1);
});

test("a stored entry written for other fields never paints, and the grid's own layout replaces it", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  await pickTable(page);
  await openGrid(page, "/memory");
  await page.evaluate(() => {
    localStorage.removeItem("filter-grid:tasks:columns");
    localStorage.setItem(
      "filter-grid:tasks:styles",
      JSON.stringify({
        "--fg-tasks-stale-title-w": "390px",
        "--fg-tasks-stale-team-d": "none",
      }),
    );
  });
  await page.reload();
  const settled = await expectStill(page);
  expect(keys(settled)).toContain("team");
  expect(widthOf(settled, "title")).not.toBe(390);
  expect(await stored(page, "filter-grid:tasks:styles")).not.toContain("stale");
});

test("Tab moves through the header cells in the saved order", async ({
  page,
}) => {
  await openGrid(page, "/memory");
  await save(page, { "filter-grid:tasks:columns": MEMORY_COLUMNS });
  await page.reload();
  await expect(page.locator("[data-header=title]")).toHaveAttribute(
    "data-pinned",
    "",
  );
  const shown = await page
    .locator("[data-part=grid-header] [data-header]")
    .evaluateAll((cells) =>
      cells
        .map((cell) => ({
          key: (cell as HTMLElement).dataset.header ?? "",
          left: cell.getBoundingClientRect().left,
        }))
        .sort((a, b) => a.left - b.left)
        .map((cell) => cell.key),
    );
  await page
    .locator("[data-part=grid-header] [role=columnheader]")
    .first()
    .click();
  const visited: string[] = [];
  for (let step = 0; step < 80 && visited.length < 6; step++) {
    await page.keyboard.press("Tab");
    const key = await page.evaluate(
      () =>
        document.activeElement?.closest<HTMLElement>(
          "[data-part=grid-header] [data-header]",
        )?.dataset.header ?? null,
    );
    if (key && visited[visited.length - 1] !== key) {
      visited.push(key);
    }
  }
  expect(visited).toEqual(shown.slice(0, visited.length));
  expect(visited.length).toBe(6);
  const labels = await page
    .locator("[data-part=grid-header] [role=columnheader][data-header]")
    .evaluateAll((cells) =>
      cells.map((cell) => (cell as HTMLElement).dataset.header),
    );
  expect(labels).toEqual(shown);
});

async function headerAction(page: Page, field: string, action: string) {
  await page.locator(`[data-header="${field}"]`).hover();
  await page.locator(`[data-header-menu="${field}"]`).click();
  await page
    .locator("[data-part=header-menu]")
    .locator(`[data-header-menu-item="${action}"]`)
    .click();
}

async function stored(page: Page, key: string): Promise<string> {
  return page.evaluate((name) => localStorage.getItem(name) ?? "", key);
}

async function arrangeMemory(page: Page): Promise<number> {
  await openGrid(page, "/memory");
  const before = await page
    .locator("[data-header=title]")
    .evaluate((cell) => cell.getBoundingClientRect().width);
  await headerAction(page, "team", "hide");
  await expect(page.locator("[data-header=team]")).toHaveCount(0);
  await dragBy(page, page.locator('[data-resize="title"]'), 150);
  await headerAction(page, "title", "pin");
  await expect(page.locator("[data-header=title]")).toHaveAttribute(
    "data-pinned",
    "",
  );
  await expect
    .poll(() => stored(page, "filter-grid:tasks:columns"))
    .toMatch(/"key":"title"[^}]*"pinned":true/);
  return Math.round(before) + 150;
}

test("journey 1: Team hidden, Title widened and pinned by hand stay so through a reload, from the first frame", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  const title = await arrangeMemory(page);
  await page.reload();
  const settled = await expectStill(page);
  expect(keys(settled)).not.toContain("team");
  expect(keys(settled).slice(0, 2)).toEqual(["number", "title"]);
  expect(Math.abs(widthOf(settled, "title") - title)).toBeLessThanOrEqual(2);
});

test("journey 2: a column dragged into place and the sidebar closed by hand stay so through a reload", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  await openGrid(page, "/orders");
  await dragTo(
    page,
    page.locator('[data-header="region"] .fg-header-label'),
    page.locator('[data-header="created_at"] .fg-header-label'),
  );
  await expect
    .poll(() => stored(page, "filter-grid:orders:columns"))
    .toMatch(/"key":"order_number".*"key":"region".*"key":"created_at"/);
  await page.reload();
  const settled = await expectStill(page);
  expect(keys(settled).slice(0, 3)).toEqual([
    "order_number",
    "region",
    "created_at",
  ]);
  await page.goto("/parts/sidebar");
  await expect(page.locator("[data-skeleton]")).toHaveCount(0);
  const wasOpen = (await page.locator("aside.fg-sidebar").count()) > 0;
  await page.locator("[data-part=filter-sidebar-trigger]:visible").click();
  await expect
    .poll(() => stored(page, "filter-grid:orders:sidebar"))
    .toBe(String(!wasOpen));
  await page.reload();
  const sidebar = await expectStill(page);
  expect(sidebar.sidebar > 0).toBe(!wasOpen);
});

test("journey 3: a row panel widened by its handle opens at that width after a reload", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  await openGrid(page, "/orders");
  const row = await firstRowKey(page);
  const handle = page.locator("[data-part=row-panel-handle]");
  await dragBy(page, handle, -120);
  await expect
    .poll(() => stored(page, "filter-grid:orders:row-panel"))
    .toMatch(/"width":\d+/);
  const saved = JSON.parse(await stored(page, "filter-grid:orders:row-panel"))
    .width as number;
  await page.goto(`/orders?row=${row}`);
  const { samples } = await readWatch(page);
  const panels = samples.filter((sample) => sample.panel > 0);
  expect(panels.length).toBeGreaterThan(0);
  expect(panels.map((sample) => sample.panel)).toEqual(
    panels.map(() => Math.round(saved)),
  );
});

test("journey 4: columns arranged by hand show on arrival after going home and clicking back to /memory", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  const title = await arrangeMemory(page);
  await page.goto("/");
  await page.evaluate(() => {
    (window as unknown as { layoutWatch: Watch }).layoutWatch.samples.length =
      0;
  });
  await page.locator('a[href="/memory"]').first().click();
  await expect(page).toHaveURL(/\/memory$/);
  const settled = await expectStill(page);
  expect(keys(settled)).not.toContain("team");
  expect(Math.abs(widthOf(settled, "title") - title)).toBeLessThanOrEqual(2);
});

test("journey 5: Customer widened by dragging on /orders paints at its new width from the first frame after a reload", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  await openGrid(page, "/orders");
  const before = await page
    .locator("[data-header=customer_name]")
    .evaluate((cell) => cell.getBoundingClientRect().width);
  await dragBy(page, page.locator('[data-resize="customer_name"]'), 120);
  await expect
    .poll(() => stored(page, "filter-grid:orders:styles"))
    .toContain(`"${Math.round(before) + 120}px"`);
  await page.reload();
  const settled = await expectStill(page);
  expect(
    Math.abs(widthOf(settled, "customer_name") - (Math.round(before) + 120)),
  ).toBeLessThanOrEqual(2);
});

test("calculated columns journey 4: Avg. item hidden, then shown and dragged into place, stays so through each reload from the first frame", async ({
  page,
}) => {
  await page.addInitScript(watchLayout);
  await openGrid(page, "/orders");
  await page.locator("[data-part=columns-menu-trigger]").click();
  await page.locator('[data-column-toggle="average_item"]').click();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-header="average_item"]')).toHaveCount(0);
  await expect
    .poll(() => stored(page, "filter-grid:orders:columns"))
    .toMatch(/"key":"average_item"[^}]*"visible":false/);
  await page.reload();
  const hidden = await expectStill(page);
  expect(keys(hidden)).not.toContain("average_item");
  await page.locator("[data-part=columns-menu-trigger]").click();
  await page.locator('[data-column-toggle="average_item"]').click();
  await page.keyboard.press("Escape");
  await dragTo(
    page,
    page.locator('[data-header="average_item"] .fg-header-label'),
    page.locator('[data-header="created_at"] .fg-header-label'),
  );
  await expect
    .poll(() => stored(page, "filter-grid:orders:columns"))
    .toMatch(/"key":"order_number".*"key":"average_item".*"key":"created_at"/);
  await page.reload();
  const moved = await expectStill(page);
  expect(keys(moved).slice(0, 3)).toEqual([
    "order_number",
    "average_item",
    "created_at",
  ]);
});
