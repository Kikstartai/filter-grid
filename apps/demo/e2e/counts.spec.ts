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

function digits(text: string): number {
  return Number(text.replace(/\D/g, ""));
}

test("the default and Paid counts are exact, and facet counts and totals run live", async ({
  page,
}) => {
  await openGrid(page, "/orders");
  await expectCount(page, await apiCount(""));
  await expect(countValue(page)).not.toContainText("+");
  const facets = await texts(page.locator("[data-facet] bdi:first-child"));
  expect(facets[0]).toBe("All");
  expect(facets).toHaveLength(8);
  await expect(page.locator(".qg-facet-note")).toHaveText(
    "Counts follow the other filters.",
  );
  const paid = await apiCount("f.status_code.in=paid");
  await expect
    .poll(async () =>
      digits(
        (await page
          .locator('[data-facet="paid"] [data-facet-count]')
          .textContent()) ?? "",
      ),
    )
    .toBe(paid);
  await pick(page, "status_code", "paid");
  await expectCount(page, paid);
  expect(await urlPath(page)).toBe("/orders?f.status_code.in=paid");
  await expect(total(page)).toHaveAttribute("data-total", "live");
  await expect(
    total(page).locator("[data-total-field=total] [data-total-sum]"),
  ).toHaveText(/\d/);
  await expect(
    total(page).locator("[data-total-field=item_count] [data-total-sum]"),
  ).toHaveText(/\d/);
});

test("facet counts follow the other filters", async ({ page }) => {
  await openGrid(page, "/orders?f.region.in=gauteng");
  const paid = await apiCount("f.region.in=gauteng&f.status_code.in=paid");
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

test("Paid in a week counts the rows the server counts", async ({ page }) => {
  const query =
    "f.status_code.in=paid&f.created_at.between=2026-11-01T00:00:00.000000Z..2026-11-07T23:59:59.999999Z";
  await openGrid(page, `/orders?${query}`);
  const rows = await apiCount(query);
  expect(rows).toBeGreaterThan(0);
  await expectCount(page, rows);
  await expect(countValue(page)).not.toContainText("+");
});

test("an in-memory grid counts exactly and sums live", async ({ page }) => {
  await openGrid(page, "/memory?f.team.in=growth");
  await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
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
