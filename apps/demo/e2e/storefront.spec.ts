import { expect, test } from "./fixtures";

const items = "[data-part=paged-items] > li";
const titles = `${items} .qg-card-title`;
const loadMore = "[data-load-more]";

test.describe("without script", () => {
  test.use({ javaScriptEnabled: false });

  test("the first page is in the HTML, and the next link opens the page after it", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(page.locator(items)).toHaveCount(24);
    const last = await page.locator(titles).last().textContent();
    const next = page.locator(`a${loadMore}[rel=next]`);
    await expect(next).toHaveText("Load more");
    await next.click();
    await expect(page).toHaveURL(/\/storefront\?cursor=/);
    await expect(page.locator(items)).toHaveCount(24);
    const first = await page.locator(titles).first().textContent();
    expect(
      [last, first].sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual([last, first]);
    expect(first).not.toBe(last);
  });
});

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

test("with script, Load more appends the next page from the GET route, with no server action or Data API request", async ({
  page,
}) => {
  const requests = recordRequests(page);
  const actions = recordServerActions(page);
  const reads = page.waitForRequest(
    (request) =>
      request.method() === "GET" &&
      new URL(request.url()).pathname === "/api/storefront/rows",
  );
  await page.goto("/storefront");
  await expect(page.locator(items)).toHaveCount(24);
  await page.getByRole("link", { name: "Load more" }).click();
  await expect(page.locator(items)).toHaveCount(48);
  await expect(page).toHaveURL(/\/storefront$/);
  await expect(page.locator("[data-status=loaded]")).toHaveText(
    "48 rows loaded in 2 keyset pages",
  );
  expect(new URL((await reads).url()).searchParams.get("cursor")).toBeTruthy();
  expect(listStorefrontReads(requests)).toEqual(["/api/storefront/rows"]);
  expect(actions).toEqual([]);
  expect(listDataApiRequests(page, requests)).toEqual([]);
});

test("a category keeps every page filtered through the GET route, with no server action or Data API request", async ({
  page,
}) => {
  const requests = recordRequests(page);
  const actions = recordServerActions(page);
  await page.goto("/storefront");
  await expect(page.locator(items)).toHaveCount(24);
  const facets = page.getByRole("group", { name: "Category" });
  const lighting = facets.getByRole("button", { name: /^Lighting/ });
  await lighting.click();
  await expect(lighting).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/f\.category\.in=lighting/);
  await expect(page.locator(`${items} .qg-badge`).first()).toHaveAttribute(
    "data-value",
    "lighting",
  );
  await expect(page.locator(items)).toHaveCount(24);
  await page.getByRole("link", { name: "Load more" }).click();
  await expect(page.locator(items)).toHaveCount(48);
  const badges = await page
    .locator(`${items} .qg-badge`)
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-value")),
    );
  expect(new Set(badges)).toEqual(new Set(["lighting"]));
  await expect(page.locator(loadMore)).toHaveCount(0);
  expect(new Set(listStorefrontReads(requests))).toEqual(
    new Set(["/api/storefront/rows", "/api/storefront/facets"]),
  );
  expect(actions).toEqual([]);
  expect(listDataApiRequests(page, requests)).toEqual([]);
});

test.describe("at phone width", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("Tab reaches Load more and Enter loads the next page", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await expect(page.locator(items)).toHaveCount(24);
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
    await expect(page.locator(items)).toHaveCount(48);
    await expect(page.locator("[data-status=loaded]")).toHaveText(
      "48 rows loaded in 2 keyset pages",
    );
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

    test("every category and the heading show whole, the facets sit above the products, and nothing covers a card", async ({
      page,
    }) => {
      await page.goto("/storefront");
      await expect(page.locator(items)).toHaveCount(24);
      const [facets] = await listBoxes(page, ".qg-facets");
      const [list] = await listBoxes(page, "[data-part=paged-items]");
      expect(facets.y + facets.height).toBeLessThanOrEqual(list.y);
      const [strip] = await listBoxes(page, ".qg-facet-list");
      expect(strip.x).toBeGreaterThanOrEqual(facets.x);
      expect(strip.x + strip.width).toBeLessThanOrEqual(
        facets.x + facets.width + 0.5,
      );
      const viewport = page.viewportSize() ?? size;
      for (const button of await listBoxes(page, ".qg-facets .qg-facet")) {
        expect(button.x).toBeGreaterThanOrEqual(strip.x - 0.5);
        expect(button.x + button.width).toBeLessThanOrEqual(
          Math.min(strip.x + strip.width, viewport.width) + 0.5,
        );
        expect(button.y + button.height).toBeLessThanOrEqual(
          facets.y + facets.height + 0.5,
        );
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
