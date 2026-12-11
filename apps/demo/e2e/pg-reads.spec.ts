import type { Page, Request } from "@playwright/test";

import {
  apiGroups,
  countValue,
  expect,
  openGrid,
  scrollToEnd,
  test,
  total,
} from "./fixtures";
import { readSentRequest } from "./grid-oracle";

const JOURNEY = "/orders?q=son&group=status_code&sort=total.asc";

// Board moves change each status's count, so the groups are checked against the server's answer, in its order.
const STATUSES = [
  "completed",
  "shipped",
  "paid",
  "pending",
  "cancelled",
  "refunded",
  "failed",
];

function watchRequests(page: Page): Request[] {
  const seen: Request[] = [];
  page.on("request", (request) => {
    if (["fetch", "xhr"].includes(request.resourceType())) {
      seen.push(request);
    }
  });
  return seen;
}

function spaced(text: string | null): string {
  return (text ?? "").replace(/\s/g, " ");
}

async function expectSummary(page: Page) {
  await expect(countValue(page)).toHaveAttribute("data-count", "18402");
  await expect
    .poll(async () =>
      spaced(
        await total(page)
          .locator("[data-total-field=total] [data-total-sum]")
          .textContent(),
      ),
    )
    .toBe("R 1 971 573,59");
  await expect
    .poll(async () =>
      spaced(
        await total(page)
          .locator("[data-total-field=item_count] [data-total-sum]")
          .textContent(),
      ),
    )
    .toBe("84 608");
}

// The grid's reads: a request to the orders routes, or to any host other than the demo's own.
function listReads(page: Page, requests: Request[]): string[] {
  const origin = new URL(page.url()).origin;
  return requests.flatMap((request) => {
    const url = new URL(request.url());
    return url.origin !== origin || url.pathname.startsWith("/api/orders/")
      ? [`${url.origin === origin ? "" : url.origin}${url.pathname}`]
      : [];
  });
}

function isPage(request: Request): boolean {
  const url = new URL(request.url());
  return (
    url.pathname === "/api/orders/rows" &&
    readSentRequest(url.href)?.limit !== 0
  );
}

test.describe("journey 1: the orders read over the demo's own GET routes", () => {
  test("a grouped search counts, totals and groups like the server, and Failed lists its rows", async ({
    page,
  }) => {
    const requests = watchRequests(page);
    await openGrid(page, JOURNEY);
    await expectSummary(page);
    const groups = await apiGroups("q=son&group=status_code");
    expect(groups.map((item) => item.value)).toEqual(STATUSES);
    for (const { value, count } of groups) {
      await expect
        .poll(async () =>
          (
            (await page
              .locator(`[data-group-count='${value}']`)
              .textContent()) ?? ""
          ).replace(/\D/g, ""),
        )
        .toBe(String(count));
    }
    await page.locator(`[data-group-toggle='failed']`).click();
    await expect(page.locator("[data-row-id]").first()).toBeVisible();
    expect(new Set(listReads(page, requests))).toEqual(
      new Set(["/api/orders/rows"]),
    );
  });

  test("the browser reads the first page from the route, and a scroll reads the next page after its cursor", async ({
    page,
  }) => {
    const requests = watchRequests(page);
    await openGrid(page, "/orders?q=son&sort=total.asc");
    await expectSummary(page);
    await expect(page.locator("[data-row-id]").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const pages = () => requests.filter(isPage);
    expect(pages()).toHaveLength(1);
    expect(readSentRequest(pages()[0].url())?.cursor).toBeNull();
    await expect
      .poll(
        async () => {
          await scrollToEnd(page);
          return pages().length;
        },
        { timeout: 15_000 },
      )
      .toBeGreaterThan(1);
    const next = new URL(pages()[1].url());
    expect(next.pathname).toBe("/api/orders/rows");
    expect(readSentRequest(next.href)?.cursor).toBeTruthy();
    expect(new Set(listReads(page, requests))).toEqual(
      new Set(["/api/orders/rows"]),
    );
  });
});

test.describe("journey 1 at phone width", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the count and totals match the server", async ({ page }) => {
    const requests = watchRequests(page);
    await openGrid(page, "/orders?q=son&sort=total.asc");
    await expectSummary(page);
    expect(new Set(listReads(page, requests))).toEqual(
      new Set(["/api/orders/rows"]),
    );
  });
});
