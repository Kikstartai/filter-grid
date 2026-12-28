import { expect, test } from "./fixtures";
import { cumulativeLayoutShift, SCHEMES } from "./theme";

const PATHS = [
  "/orders",
  "/orders?f.status_code.in=paid&sort=total.desc",
  "/orders?view-type=list",
  "/orders?view-type=cards",
  "/orders?view-type=board",
  "/memory",
  "/memory?view-type=list",
  "/memory?view-type=cards",
  "/memory?view-type=board",
  "/restyled",
  "/restyled?f.status_code.in=paid",
  "/rtl",
  "/rtl?view-type=list",
  "/rtl?view-type=cards",
  "/rtl?f.status_code.in=paid",
  "/parts/grid",
  "/parts/pills?f.status_code.in=paid",
  "/localized/en?q=a",
  "/components",
];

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
