import type { Page } from "@playwright/test";

import { expect, loaded, openGrid, test } from "./fixtures.ts";
import { PAGE_SIZE, PAGED_ROW_COUNT } from "./fixture.ts";

const box = (page: Page) =>
  page.getByRole("checkbox", { name: "Select all loaded rows" });
const checks = (page: Page) =>
  page.getByRole("checkbox", { name: "Select row" });
const ticked = (page: Page) =>
  page.locator('[data-select-row][aria-checked="true"]');
const selectedRows = (page: Page) => page.locator("[data-selection=rows]");
const offer = (page: Page) => page.locator("[data-select-matching]");

async function expectState(page: Page, state: "true" | "false" | "mixed") {
  await expect(box(page)).toHaveAttribute("aria-checked", state);
}

async function loadNextPage(page: Page) {
  await page
    .locator(
      "[data-part=cards-scroller], [data-part=list-scroller], [data-part=grid-scroller]",
    )
    .evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(loaded(page)).toHaveAttribute(
    "data-value",
    String(PAGED_ROW_COUNT),
  );
}

// The box, the line and the first row: where each is, and how tall the line is.
function readPlaces(page: Page) {
  return page.evaluate(() =>
    ["[data-select-all]", ".fg-selection-cell", "[data-select-row]"].map(
      (selector) => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        return rect && [rect.x, rect.y, rect.width, rect.height];
      },
    ),
  );
}

export function testSelectAll(viewType: "cards" | "list" | "table") {
  const open = (page: Page) => openGrid(page, `/paged-${viewType}`);

  test(`in the ${viewType}, select all ticks every loaded row, is partly on after one is unticked, and clears when everything is ticked`, async ({
    page,
  }) => {
    await open(page);
    await expectState(page, "false");
    await box(page).click();
    await expectState(page, "true");
    await expect(selectedRows(page)).toHaveText(`${PAGE_SIZE} selected`);
    await expect(checks(page).first()).toBeChecked();
    await checks(page).first().click();
    await expectState(page, "mixed");
    await expect(selectedRows(page)).toHaveText(`${PAGE_SIZE - 1} selected`);
    await box(page).click();
    await expectState(page, "true");
    await box(page).click();
    await expectState(page, "false");
    await expect(ticked(page)).toHaveCount(0);
  });

  test(`in the ${viewType}, every matching row is offered after select all, and a bulk action gets the query`, async ({
    page,
  }) => {
    await open(page);
    await checks(page).first().click();
    await expect(offer(page)).toHaveCount(0);
    await box(page).click();
    await page.locator("[data-bulk]").click();
    await expect(page.locator("[data-bulk-sent]")).toHaveAttribute(
      "data-bulk-sent",
      `${PAGE_SIZE} ids`,
    );
    await expect(offer(page)).toHaveText(
      `Select all ${PAGED_ROW_COUNT} rows that match`,
    );
    await offer(page).click();
    await expect(page.locator("[data-selection=matching]")).toBeVisible();
    await expectState(page, "true");
    await page.locator("[data-bulk]").click();
    await expect(page.locator("[data-bulk-sent]")).toHaveAttribute(
      "data-bulk-sent",
      "matching",
    );
    await box(page).click();
    await expectState(page, "false");
    await expect(page.locator("[data-selection=matching]")).toHaveCount(0);
  });

  test(`in the ${viewType}, a page loaded after select all is not ticked, and the box is partly on`, async ({
    page,
  }) => {
    await open(page);
    await box(page).click();
    await loadNextPage(page);
    await expectState(page, "mixed");
    await expect(selectedRows(page)).toHaveText(`${PAGE_SIZE} selected`);
    await expect(checks(page).last()).not.toBeChecked();
  });

  test(`in the ${viewType}, a page loaded while everything matching is selected is ticked, and the box never leaves on`, async ({
    page,
  }) => {
    await open(page);
    await box(page).click();
    await offer(page).click();
    await box(page).evaluate((el) => {
      const seen: (string | null)[] = [];
      Object.assign(window, { seen });
      new MutationObserver(() =>
        seen.push(el.getAttribute("aria-checked")),
      ).observe(el, { attributeFilter: ["aria-checked"] });
    });
    await loadNextPage(page);
    await expect(checks(page).last()).toBeChecked();
    await expectState(page, "true");
    expect(
      await page.evaluate(() => (window as { seen?: string[] }).seen),
    ).toEqual([]);
  });

  for (const width of [null, 320]) {
    test(`in the ${viewType}, no selection moves the box, the line or the rows${width ? ` at ${width}px` : ""}`, async ({
      page,
    }) => {
      if (width) {
        await page.setViewportSize({ width, height: 812 });
      }
      await open(page);
      const before = await readPlaces(page);
      await checks(page).first().click();
      await expect(selectedRows(page)).toHaveText("1 selected");
      expect(await readPlaces(page)).toEqual(before);
      await box(page).click();
      await expect(offer(page)).toBeVisible();
      expect(await readPlaces(page)).toEqual(before);
      await offer(page).click();
      await expect(page.locator("[data-selection=matching]")).toBeVisible();
      expect(await readPlaces(page)).toEqual(before);
      await box(page).click();
      await expectState(page, "false");
      expect(await readPlaces(page)).toEqual(before);
    });
  }

  test(`in the ${viewType}, unticking one row or leaving the view type ends everything matching`, async ({
    page,
  }) => {
    await open(page);
    await box(page).click();
    await offer(page).click();
    const matching = page.locator("[data-selection=matching]");
    await expect(matching).toBeVisible();
    await checks(page).first().click();
    await expect(selectedRows(page)).toHaveText(`${PAGE_SIZE - 1} selected`);
    await box(page).click();
    await offer(page).click();
    await expect(matching).toBeVisible();
    await page
      .getByRole("radio", { name: viewType === "cards" ? "Table" : "Cards" })
      .click();
    await expect(
      page.locator(viewType === "cards" ? ".fg-row" : ".fg-cards-slot").first(),
    ).toBeVisible();
    await expect(matching).toBeHidden();
    await expectState(page, "false");
    await expect(checks(page).first()).not.toBeChecked();
  });

  test(`in the ${viewType}, a tick draws no title again`, async ({ page }) => {
    await open(page);
    await checks(page).first().click();
    const before = await page.evaluate(() => window.titleDraws);
    expect(before).toBeGreaterThan(0);
    await checks(page).nth(1).click();
    await box(page).click();
    await expectState(page, "true");
    expect(await page.evaluate(() => window.titleDraws)).toBe(before);
  });

  test(`in the ${viewType}, Tab goes through the bar in the order it is shown`, async ({
    page,
  }) => {
    await open(page);
    await box(page).click();
    await expect(offer(page)).toBeVisible();
    const bar = page.locator(".fg-selection");
    const shown = await bar.locator("button").evaluateAll((buttons) =>
      buttons
        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
        .map((el) => ({ el, rect: el.getBoundingClientRect() }))
        .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
        .map(({ el }) => el.textContent),
    );
    await bar.getByRole("button", { name: "Clear selection" }).focus();
    const reached: (string | null)[] = [];
    for (const _ of shown) {
      reached.push(await page.locator(":focus").textContent());
      await page.keyboard.press("Tab");
    }
    expect(reached).toEqual(shown);
  });

  test(`in the ${viewType}, Tab reaches the box, Space presses it, and it says off, partly on or on`, async ({
    page,
  }) => {
    await open(page);
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      if (await box(page).evaluate((el) => el === document.activeElement)) {
        break;
      }
    }
    await expect(box(page)).toBeFocused();
    await expect(box(page)).toMatchAriaSnapshot(
      `- checkbox "Select all loaded rows"`,
    );
    await page.keyboard.press("Space");
    await expect(box(page)).toMatchAriaSnapshot(
      `- checkbox "Select all loaded rows" [checked]`,
    );
    await expect(box(page)).toBeFocused();
    await checks(page).first().press("Space");
    await expect(box(page)).toMatchAriaSnapshot(
      `- checkbox "Select all loaded rows" [checked=mixed]`,
    );
    await box(page).press("Space");
    await expectState(page, "true");
  });

  // The list takes its line away with its rows while a query loads; the table keeps it.
  if (viewType === "table") {
    test(`in a narrow table, a sort of a result of one page never changes the line above the rows`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await openGrid(page, `/paged-table?f.team.in=north&f.status.in=done`);
      const before = await readPlaces(page);
      const moved = page.evaluate(
        (top) =>
          new Promise<boolean>((resolve) => {
            const end = performance.now() + 1500;
            const watch = () => {
              const now = document
                .querySelector(".fg-selection-cell")
                ?.getBoundingClientRect().height;
              if (now !== undefined && now !== top) {
                resolve(true);
              } else if (performance.now() > end) {
                resolve(false);
              } else {
                requestAnimationFrame(watch);
              }
            };
            watch();
          }),
        before[1]?.[3],
      );
      await page.locator("[data-part=sort-button]").click();
      await page.locator("[data-sort-entry^=title]").first().click();
      expect(await moved).toBe(false);
      expect(await readPlaces(page)).toEqual(before);
    });
  }
}
