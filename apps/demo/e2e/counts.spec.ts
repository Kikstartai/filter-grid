import type { Page } from "@playwright/test";

import {
  apiCount,
  countValue,
  expect,
  expectCount,
  openGrid,
  pick,
  test,
  texts,
  total,
  urlPath,
} from "./fixtures";

async function exactCount(page: Page, query: string): Promise<number> {
  const response = await page.request.get(`/api/orders/count?${query}&exact=1`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { count: number; capped: boolean };
  expect(body.capped).toBe(false);
  return body.count;
}

function digits(text: string): number {
  return Number(text.replace(/\D/g, ""));
}

test("the default and Paid counts are capped, and facet counts and totals run live", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await expectCount(page, 10000);
  await expect(countValue(page)).toHaveText(/^10\s000\+ rows$/);
  const facets = await texts(page.locator("[data-facet] bdi:first-child"));
  expect(facets[0]).toBe("All");
  expect(facets).toHaveLength(8);
  await expect(page.locator(".qg-facet-note")).toHaveText(
    "Counts follow the other filters.",
  );
  const paidExact = await exactCount(page, "f.status_code.any_of=paid");
  await expect
    .poll(async () =>
      digits(
        (await page
          .locator('[data-facet="paid"] [data-facet-count]')
          .textContent()) ?? "",
      ),
    )
    .toBe(paidExact);
  const paid = await apiCount(page, "f.status_code.any_of=paid");
  await pick(page, "status_code", "paid");
  await expectCount(page, paid);
  expect(await urlPath(page)).toBe("/orders?f.status_code.any_of=paid");
  await expect(total(page)).toHaveAttribute("data-total", "live");
  await expect(
    total(page).locator("[data-total-field=total] [data-total-sum]"),
  ).toHaveText(/\d/);
  await expect(
    total(page).locator("[data-total-field=item_count] [data-total-sum]"),
  ).toHaveText(/\d/);
});

test("facet counts follow the other filters", async ({ page }) => {
  await openGrid(page, "/orders?f.region.any_of=gauteng");
  const paid = await exactCount(
    page,
    "f.region.any_of=gauteng&f.status_code.any_of=paid",
  );
  await expect
    .poll(async () =>
      digits(
        (await page
          .locator('[data-facet="paid"] [data-facet-count]')
          .textContent()) ?? "",
      ),
    )
    .toBe(paid);
  for (const count of await texts(page.locator("[data-facet-count]"))) {
    expect(count).not.toBe("");
  }
  await expect(page.locator(".qg-facet-note")).toHaveText(
    "Counts follow the other filters.",
  );
});

test("a capped count turns exact on Exact count, and the server answers it", async ({
  page,
}) => {
  const query =
    "f.status_code.any_of=paid&f.total.between=20000..60000&sort=total.desc";
  await openGrid(page, `/orders?${query}`);
  await expectCount(page, 10000);
  await expect(countValue(page)).toHaveText(/^10\s000\+ rows$/);
  await expect(total(page)).toHaveAttribute("data-total", "live");
  const exact = page.locator("[data-count-exact]");
  await expect(exact).toBeEnabled();
  await expect(exact).not.toHaveAttribute("aria-disabled", "true");
  const rows = await exactCount(
    page,
    "f.status_code.any_of=paid&f.total.between=20000..60000",
  );
  expect(rows).toBeGreaterThan(10000);
  await exact.click();
  await expectCount(page, rows, "exact");
  await expect(countValue(page)).not.toContainText("+");
  await expect(exact).toHaveCount(0);
});

test("Paid in a week counts under the cap, with no Exact count to ask for", async ({
  page,
}) => {
  await openGrid(
    page,
    "/orders?f.status_code.any_of=paid&f.created_at.between=2026-11-01T00:00:00.000000Z..2026-11-07T23:59:59.999999Z",
  );
  await expect(countValue(page)).toHaveAttribute("data-count-source", "exact");
  const rows = await countValue(page).getAttribute("data-count");
  expect(Number(rows)).toBeGreaterThan(0);
  expect(Number(rows)).toBeLessThan(10000);
  await expect(countValue(page)).not.toContainText("+");
  await expect(page.locator("[data-count-exact]")).toHaveCount(0);
});

test("an in-memory grid counts exactly and sums live", async ({ page }) => {
  await openGrid(page, "/memory?f.team.any_of=growth");
  await expect(countValue(page)).toHaveAttribute("data-count-source", "exact");
  await expect(total(page).first()).toHaveAttribute("data-total", "live");
  await expect(
    total(page).locator("[data-total-field=budget] [data-total-sum]"),
  ).toHaveText(/\d/);
});

test("the totals row keeps each sum under its column while the grid scrolls sideways", async ({
  page,
}) => {
  await openGrid(page, "/memory");
  const header = page.locator('[data-header="budget"]');
  const sum = page.locator(".qg-total-row [data-total-field=budget]");
  await expect(sum.locator("[data-total-sum]")).toBeVisible();
  const startOf = async () => {
    const [head, cell] = await Promise.all([
      header.boundingBox(),
      sum.boundingBox(),
    ]);
    return [head?.x, cell?.x];
  };
  const [before, beforeCell] = await startOf();
  expect(beforeCell).toBe(before);
  await page
    .locator("[data-part=grid-scroller]")
    .evaluate((element) => element.scrollBy({ left: 300 }));
  await expect.poll(startOf).not.toEqual([before, beforeCell]);
  const [after, afterCell] = await startOf();
  expect(afterCell).toBe(after);
  await expect(page.locator("[data-part=grid-total-caption]")).toHaveCount(0);
});
