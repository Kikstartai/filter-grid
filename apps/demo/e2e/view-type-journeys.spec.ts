import type { Page } from "@playwright/test";

import { expect, open, openGrid, test } from "./fixtures";

const switcher = (page: Page) =>
  page.getByRole("radiogroup", { name: "View type" });

async function recordFirstFrame(page: Page) {
  await page.addInitScript(() => {
    const seen = { table: false };
    Object.assign(window, { __seen: seen });
    const check = () => {
      const grid = document.querySelector<HTMLElement>("[data-part=grid]");
      if (grid && grid.checkVisibility()) {
        seen.table = true;
      }
    };
    new MutationObserver(check).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  });
}

for (const size of [
  { name: "desktop", width: 1280, height: 800, landing: "Table" },
  { name: "phone", width: 375, height: 812, landing: "List" },
]) {
  test.describe(`view type journeys at ${size.name} width`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test("journey 1: Board writes view-type=board and Table removes it", async ({
      page,
    }) => {
      await openGrid(page, "/orders?view-type=table");
      await switcher(page).getByRole("radio", { name: "Board" }).click();
      await expect(page.locator("[data-column]").first()).toBeVisible();
      await expect(page).toHaveURL(/view-type=board/);
      await switcher(page).getByRole("radio", { name: "Table" }).click();
      await expect(page.locator("[data-part=grid]")).toBeVisible();
      await expect(page).not.toHaveURL(/view-type=/);
    });

    test("journey 2: a list address paints the list first, with List checked", async ({
      page,
    }) => {
      await recordFirstFrame(page);
      await open(page, "/orders?view-type=list");
      await expect(page.locator("[data-card]").first()).toBeVisible();
      await expect(
        switcher(page).getByRole("radio", { name: "List" }),
      ).toBeChecked();
      expect(
        await page.evaluate(
          () => (window as unknown as { __seen: { table: boolean } }).__seen,
        ),
      ).toEqual({ table: false });
    });

    test("journey 3: List, Board, then Back twice returns through List to Table", async ({
      page,
    }) => {
      await openGrid(page, "/orders?view-type=table");
      await switcher(page).getByRole("radio", { name: "List" }).click();
      await expect(page).toHaveURL(/view-type=list/);
      await switcher(page).getByRole("radio", { name: "Board" }).click();
      await expect(page).toHaveURL(/view-type=board/);
      await page.goBack();
      await expect(page).toHaveURL(/view-type=list/);
      await expect(page.locator("[data-card]").first()).toBeVisible();
      await page.goBack();
      await expect(page).not.toHaveURL(/view-type=(list|board)/);
      await expect(page.locator("[data-part=grid]")).toBeVisible();
    });

    test("journey 4: an Edit link opens the table with List disabled, and an explicit list keeps the list without Edit mode", async ({
      page,
    }) => {
      await openGrid(page, "/editing?edit=1");
      await expect(page.locator("[data-part=grid]")).toBeVisible();
      await expect(
        switcher(page).getByRole("radio", { name: "List" }),
      ).toBeDisabled();
      await openGrid(page, "/editing?view-type=list&edit=1");
      await expect(
        switcher(page).getByRole("radio", { name: "List" }),
      ).toBeChecked();
      await expect(page.locator("[data-card]").first()).toBeVisible();
      await expect(page.locator("[data-part=grid]")).toHaveCount(0);
    });

    test("journey 5: the old layout key is ignored and the default view type shows", async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await openGrid(page, "/orders?layout=board");
      await expect(page.locator("[data-column]")).toHaveCount(0);
      await expect(
        switcher(page).getByRole("radio", { name: size.landing }),
      ).toBeChecked();
      expect(errors).toEqual([]);
    });

    test("journey 6: Tab reaches the View type switch and each option reads its name", async ({
      page,
    }) => {
      await openGrid(page, "/orders?view-type=table");
      let inside = false;
      for (let presses = 0; presses < 60 && !inside; presses += 1) {
        await page.keyboard.press("Tab");
        inside = await switcher(page).evaluate((group) =>
          group.contains(document.activeElement),
        );
      }
      expect(inside).toBe(true);
      const names = await switcher(page)
        .getByRole("radio")
        .evaluateAll((radios) =>
          radios.map((radio) => radio.textContent?.trim()),
        );
      expect(names).toEqual(["Table", "List", "Board"]);
      for (const radio of await switcher(page).getByRole("radio").all()) {
        const clipped = await radio.evaluate(
          (element) =>
            element.scrollWidth > element.clientWidth + 1 ||
            element.getBoundingClientRect().right > window.innerWidth,
        );
        expect(clipped).toBe(false);
      }
    });
  });
}
