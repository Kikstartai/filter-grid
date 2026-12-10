import {
  expect,
  test as base,
  type Locator,
  type Page,
} from "@playwright/test";

interface Fixtures {
  pageErrors: string[];
}

export const test = base.extend<Fixtures>({
  pageErrors: [
    async ({ page }, provide) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") {
          errors.push(message.text());
        }
      });
      await provide(errors);
      expect(errors, "browser errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const loaded = (page: Page) => page.locator("[data-status=loaded]");
export const pills = (page: Page) => page.locator("[data-part=filter-pills]");
export const filterPanel = (page: Page) =>
  page.locator("[data-part=pill-filter]");

export async function openGrid(page: Page, path: string) {
  await page.goto(path);
  await expect(loaded(page)).toBeAttached();
}

export async function openBoard(page: Page) {
  await page.goto("/board");
  await expect(page.locator("[data-column]")).toHaveCount(3);
  await expect(page.locator("[data-card]").first()).toBeVisible();
}

export async function expectCount(page: Page, count: number) {
  await expect(page.locator("[data-count]")).toHaveAttribute(
    "data-count",
    String(count),
  );
}

export async function texts(locator: Locator): Promise<string[]> {
  return (await locator.allTextContents()).map((text) => text.trim());
}

export const cells = (page: Page, field: string) =>
  page.locator(`.fg-row .fg-cell[data-field="${field}"]`);

export async function column(
  page: Page,
  field: string,
  n: number,
): Promise<string[]> {
  return (await texts(cells(page, field))).slice(0, n);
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

export async function dragTo(page: Page, from: Locator, to: Locator) {
  const a = await center(from);
  const b = await center(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

export async function addFilterOption(
  page: Page,
  field: string,
  option: string,
) {
  await pills(page).locator("[data-part=add-filter-trigger]").click();
  await page.locator(`[data-add-filter="${field}"]`).click();
  await expect(filterPanel(page)).toBeVisible();
  await filterPanel(page).locator(`[data-option="${option}"]`).click();
  await expect(page).toHaveURL(new RegExp(`f\\.${field}\\.in=${option}`));
  await page.keyboard.press("Escape");
  await expect(filterPanel(page)).toHaveCount(0);
}
