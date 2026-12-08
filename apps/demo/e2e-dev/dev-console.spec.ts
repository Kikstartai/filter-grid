import {
  listCatalogRows,
  toCatalogHref,
} from "../src/core/catalog/catalog-grid-def";
import { LANGUAGE_CODES } from "../src/core/localized/languages";
import { DEMO_LINKS, PART_NAMES } from "../src/lib/site";

import { open, test } from "../e2e/fixtures";

const VALIDATION_MS = 3000;

const PATHS = [
  "/",
  ...DEMO_LINKS.map((link) => link.href),
  ...LANGUAGE_CODES.map((code) => `/localized/${code}`),
  ...PART_NAMES.map((part) => `/parts/${part}`),
  toCatalogHref(listCatalogRows()[0]),
];

for (const path of new Set(PATHS)) {
  test(`next dev logs no error on ${path}`, async ({ page }) => {
    await open(page, path);
    await page.waitForLoadState("networkidle");
    // Dev streams its instant-navigation validation after the page loads, with no signal when it is done.
    await page.waitForTimeout(VALIDATION_MS);
  });
}
