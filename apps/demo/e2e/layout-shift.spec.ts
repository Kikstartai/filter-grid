import { expect, test } from "./fixtures";
import { cumulativeLayoutShift, SCHEMES } from "./theme";

const PATHS = [
  "/orders",
  "/orders?f.status_code.in=paid&sort=total.desc",
  "/orders?layout=list",
  "/orders?layout=board",
  "/memory",
  "/memory?layout=board",
  "/restyled",
  "/rtl",
  "/rtl?layout=list",
  "/parts/grid",
  "/components",
];

const STATIC_URL_PAGES = ["/orders?", "/rtl?"];

const SIZES = [
  { width: 1500, height: 900 },
  { width: 800, height: 900 },
];

for (const scheme of SCHEMES) {
  for (const viewport of SIZES) {
    test.describe(`${scheme} at ${viewport.width} by ${viewport.height}`, () => {
      test.use({ colorScheme: scheme, viewport });

      for (const path of PATHS) {
        test(`${path} has no layout shift`, async ({ page }) => {
          test.fixme(
            STATIC_URL_PAGES.some((prefix) => path.startsWith(prefix)),
            "The orders pages prerender the default query, and a URL that differs from it is applied at hydration, after the first paint.",
          );
          // A cold load measures the web font's late swap, not the page, so the font is cached first.
          await page.goto(path);
          await page.evaluate(() => document.fonts.ready);
          await page.reload();
          await expect(page.locator("[data-skeleton]")).toHaveCount(0);
          await page.waitForLoadState("networkidle");
          expect(await cumulativeLayoutShift(page)).toBe(0);
        });
      }
    });
  }
}
