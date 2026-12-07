import type { Page } from "@playwright/test";

import { bar, countValue, expect, loaded, openGrid, test } from "./fixtures";

async function typeSearch(page: Page, text: string) {
  const input = bar(page).locator("[data-filter=search]:visible");
  await input.click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

const cases = [
  {
    code: "af",
    one: "1 ry",
    many: "400 rye",
    loadedOne: "1 ry gelaai in 1 keyset-bladsy",
  },
  {
    code: "en",
    one: "1 row",
    many: "400 rows",
    loadedOne: "1 row loaded in 1 keyset page",
  },
];

for (const { code, one, many, loadedOne } of cases) {
  test(`the ${code} count agrees with one row and with many`, async ({
    page,
  }) => {
    await openGrid(page, `/localized/${code}`);
    await expect(countValue(page)).toHaveText(many);
    await typeSearch(page, "Ship audit log");
    await expect(countValue(page)).toHaveText(one);
    await expect(loaded(page)).toHaveText(loadedOne);
    await bar(page).locator("[data-filter-clear=search]:visible").click();
    await expect(countValue(page)).toHaveText(many);
  });
}
