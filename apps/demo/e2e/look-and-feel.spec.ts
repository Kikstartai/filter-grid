import type { Page } from "@playwright/test";

import {
  expect,
  expectCount,
  filterPanel,
  groupButton,
  openFilter,
  openGrid,
  ORDERS_ROWS_PATH,
  pills,
  sortButton,
  test,
  watchUrl,
} from "./fixtures";

const pill = (page: Page, field: string) =>
  pills(page).locator(`[data-pill="${field}"]`);
const headerSort = (page: Page, field: string) =>
  page.locator(`[data-header-sort="${field}"]`);
const sortParam = (page: Page) => new URL(page.url()).searchParams.get("sort");

test.describe("the pill bar", () => {
  test("journey 1: tick two statuses in the Status pill, Escape, and the pill reads them with focus back on it", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await expect(pill(page, "status_code")).toHaveCount(0);
    const panel = await openFilter(page, "status_code");
    await panel.locator('[data-option="paid"]').click();
    await panel.locator('[data-option="shipped"]').click();
    await expect(page).toHaveURL(
      /f\.status_code\.in=paid&f\.status_code\.in=shipped/,
    );
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(pill(page, "status_code")).toHaveText("Status: Paid, Shipped");
    await expect(pill(page, "status_code")).toBeFocused();
    await expect(
      pills(page).locator('[data-pill-field="status_code"]'),
    ).toHaveAttribute("data-active", "");
  });

  test("journey 2: F adds a hidden filter, a typed value makes it active, and Clear all leaves the sort as it was", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.status_code.in=paid");
    const sortText = await sortButton(page).textContent();
    await page.getByRole("heading", { name: "Orders" }).click();
    await page.keyboard.press("f");
    await page.locator('[data-add-filter="total"]').click();
    const panel = filterPanel(page);
    await expect(panel).toBeVisible();
    await panel.locator('[data-filter="total.min"]').click();
    await page.keyboard.type("5");
    await expect(page).toHaveURL(/f\.total\.between=500\.\./);
    await page.keyboard.press("Escape");
    await expect(pill(page, "total")).toHaveText(/^Total: from R\s5,00$/);
    await pills(page).locator("[data-pills-clear]").click();
    await expect(page).not.toHaveURL(/f\./);
    await expect(sortButton(page)).toHaveText(sortText ?? "");
    await expect(pills(page).locator("[data-pills-clear]")).toHaveCount(0);
  });

  test("F typed in the search box stays text", async ({ page }) => {
    await openGrid(page, "/orders");
    const input = page.locator("[data-part=filter-bar] [data-filter=search]");
    await input.click();
    await page.keyboard.type("f");
    await expect(input).toHaveValue("f");
    await expect(page.locator("[data-part=add-filter-menu]")).toHaveCount(0);
  });

  test("an outside click closes a pill's popover, and ✕ clears an active pill", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.region.in=gauteng");
    await pill(page, "region").click();
    await expect(filterPanel(page)).toBeVisible();
    await page.getByRole("heading", { name: "Orders" }).click();
    await expect(filterPanel(page)).toHaveCount(0);
    await pills(page).locator('[data-pill-remove="region"]').click();
    await expect(page).not.toHaveURL(/f\.region/);
    await expect(pill(page, "region")).toHaveCount(0);
  });

  test("journey 6: keyboard only, Tab to Add filter, Enter on Status lands in the list, arrow, Space, Escape", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const trigger = pills(page).locator("[data-part=add-filter-trigger]");
    await page.locator("[data-part=filter-bar] [data-filter=search]").click();
    for (let step = 0; step < 6; step++) {
      if (
        await trigger.evaluate((element) => element === document.activeElement)
      ) {
        break;
      }
      await page.keyboard.press("Tab");
    }
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-add-filter="status_code"]')).toBeFocused();
    await page.keyboard.press("Enter");

    const list = filterPanel(page).locator('[data-filter="status_code"]');
    await expect(list).toBeVisible();
    await expect(list.locator('[data-option="completed"]')).toBeFocused();

    await page.keyboard.press("ArrowDown");
    await expect(list.locator('[data-option="shipped"]')).toBeFocused();
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(/f\.status_code\.in=shipped/);
    await page.keyboard.press("Escape");
    await expect(pill(page, "status_code")).toBeFocused();
    await expect(pill(page, "status_code")).toHaveText("Status: Shipped");
  });
});

test.describe("the Sort button and the header", () => {
  test("journey 3: three presses on a header sort it ascending, descending, then back to the default", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await expect(sortButton(page)).toHaveText(/Sort: Created, newest first/);
    await headerSort(page, "total").click();
    await expect.poll(() => sortParam(page)).toBe("total.asc");
    await headerSort(page, "total").click();
    await expect.poll(() => sortParam(page)).toBe("total.desc");
    await headerSort(page, "total").click();
    await expect.poll(() => sortParam(page)).toBeNull();
    await expect(sortButton(page)).toHaveText(/Sort: Created, newest first/);
  });

  test("the default column only flips", async ({ page }) => {
    await openGrid(page, "/orders");
    await headerSort(page, "created_at").click();
    await expect.poll(() => sortParam(page)).toBe("created_at.asc");
    await expect(sortButton(page)).toHaveText(/Sort: Created, oldest first/);
    await headerSort(page, "created_at").click();
    await expect.poll(() => sortParam(page)).toBeNull();
  });

  test("journey 3: Shift-click adds a further sort, the button says +1, and its ✕ removes it", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await headerSort(page, "total").click({ modifiers: ["Shift"] });
    await expect(sortButton(page).locator("[data-sort-more]")).toHaveText("+1");
    await expect(sortButton(page)).toHaveAttribute(
      "aria-description",
      /and 1 more sort$/,
    );
    await sortButton(page).click();
    await page.locator('[data-sort-remove="total"]').click();
    await expect(sortButton(page).locator("[data-sort-more]")).toHaveCount(0);
    await expect.poll(() => sortParam(page)).toBeNull();
  });

  test("a pick in the Sort menu replaces the whole sort", async ({ page }) => {
    await openGrid(page, "/orders?sort=created_at.desc,total.asc");
    await sortButton(page).click();
    await page.locator('[data-sort-entry="item_count:desc"]').click();
    await expect.poll(() => sortParam(page)).toBe("item_count.desc");
    await expect(sortButton(page).locator("[data-sort-more]")).toHaveCount(0);
  });
});

test.describe("Default sort", () => {
  test("after a second sort, Default sort puts back the def's sort", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await sortButton(page).click();
    await expect(page.locator("[data-sort-reset]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await headerSort(page, "total").click({ modifiers: ["Shift"] });
    await expect.poll(() => sortParam(page)).toBe("created_at.desc,total.desc");
    await sortButton(page).click();
    await page.locator("[data-sort-reset]").click();
    await expect.poll(() => sortParam(page)).toBeNull();
    await expect(headerSort(page, "created_at")).toHaveAttribute(
      "data-sorted",
      "desc",
    );
    await expect(sortButton(page).locator("[data-sort-more]")).toHaveCount(0);
  });

  for (const width of [800, 375]) {
    test(`at ${width}px the Default sort item is not clipped`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openGrid(
        page,
        "/orders?view-type=table&sort=created_at.desc,total.asc",
      );
      await sortButton(page).click();
      const item = page.locator("[data-sort-reset]");
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ ratio: 1 });
      const text = item.locator("bdi");
      await expect(text).toHaveText("Default sort");
      expect(
        await text.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
    });
  }
});

test.describe("the Group button", () => {
  test("journey 4: group by Status, then by Region, and the List view type has no Group button", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await expect(groupButton(page)).toHaveText("Group");
    await groupButton(page).click();
    await page.locator('[data-group-entry="status_code"]').click();
    await expect(groupButton(page)).toHaveText("Group: Status");
    await groupButton(page).click();
    await page
      .locator('[data-group-level="1"][data-subgroup-entry="region"]')
      .click();
    await expect(groupButton(page)).toHaveText("Group: Status › Region");
    await expect(page).toHaveURL(
      /group=status_code%2Cregion|group=status_code,region/,
    );
    await page.getByRole("radio", { name: "Cards" }).click();
    await expect(groupButton(page)).toHaveCount(0);
    await page.getByRole("radio", { name: "Board" }).click();
    await expect(groupButton(page)).toHaveCount(0);
  });

  test("the header's Group by Region replaces the first level", async ({
    page,
  }) => {
    await openGrid(page, "/orders?group=status_code");
    await page.locator('[data-header="region"]').hover();
    await page.locator('[data-header-menu="region"]').click();
    await page
      .locator("[data-part=header-menu]")
      .getByRole("menuitem", { name: "Group by Region" })
      .click();
    await expect(groupButton(page)).toHaveText("Group: Region");
  });

  test("the Channel header menu offers Group by Channel", async ({ page }) => {
    await openGrid(page, "/orders");
    await page.locator('[data-header="channel"]').hover();
    await page.locator('[data-header-menu="channel"]').click();
    await expect(
      page.locator('[data-part=header-menu] [data-header-menu-item="group"]'),
    ).toHaveText("Group by Channel");
  });

  test("a filtered column shows its filter icon, which opens the same filter", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.status_code.in=paid");
    await expect(page.locator("[data-header-filter]")).toHaveCount(1);
    await page.locator('[data-header-filter="status_code"]').click();
    await expect(
      page.locator('[data-filter="status_code"] [data-option="paid"]'),
    ).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("row height on /orders", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("every row in the first page is one line tall", async ({ page }) => {
    await openGrid(page, "/orders");
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll(".fg-row")].map(
        (row) => row.getBoundingClientRect().height,
      ),
    );
    expect(heights.length).toBeGreaterThan(5);
    const [first] = heights;
    for (const height of heights) {
      expect(Math.abs(height - first)).toBeLessThanOrEqual(1);
    }
  });

  test("a cut-off note shows its full text on hover", async ({ page }) => {
    await openGrid(page, "/orders");
    const notes = page.locator('.fg-row [data-field="note"]');
    const index = await notes.evaluateAll((all) =>
      all.findIndex((el) =>
        [el, ...el.querySelectorAll("*")].some(
          (inner) => inner.scrollWidth > inner.clientWidth + 1,
        ),
      ),
    );
    expect(index).toBeGreaterThanOrEqual(0);
    const cut = notes.nth(index);
    const full = (await cut.textContent())?.trim() ?? "";
    await cut.hover();
    const tooltip = page.locator("[data-part=cell-tooltip]");
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText(full);
  });
});

const sameRow = async (
  page: Page,
  first: string,
  second: string,
): Promise<number> => {
  const a = await page.locator(first).first().boundingBox();
  const b = await page.locator(second).first().boundingBox();
  return Math.abs(
    (a?.y ?? 0) + (a?.height ?? 0) / 2 - (b?.y ?? 0) - (b?.height ?? 0) / 2,
  );
};

const firstFocusable =
  'button:not([disabled]), input:not([disabled]), [role="option"], [tabindex="0"]';

test.describe("the operator sits in the header corner", () => {
  test("a pill's popover puts the operator beside its title, and its body starts with the values", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const panel = await openFilter(page, "created_at");
    const head = panel.locator("[data-filter-head]");
    await expect(head.locator(".fg-popover-title")).toBeVisible();
    await expect(head.locator(".fg-op")).toBeVisible();
    expect(
      await sameRow(
        page,
        ".fg-popover-filter .fg-popover-title",
        ".fg-popover-filter .fg-op",
      ),
    ).toBeLessThan(4);
    await expect(
      panel.locator(".fg-filter-body").locator(firstFocusable).first(),
    ).toHaveAttribute("data-option", "today");
  });

  test("a sidebar section puts the operator beside its label, and its body starts with the values", async ({
    page,
  }) => {
    await openGrid(page, "/rtl");
    await page
      .locator("[data-part=filter-sidebar]:visible [data-part=sidebar-add]")
      .click();
    await page.locator('[data-add-filter="created_at"]').click();
    const section = page.locator(
      '[data-part=filter-sidebar]:visible [data-section="created_at"]',
    );
    const head = section.locator("[data-filter-head]");
    await expect(head.locator("[data-section-toggle]")).toBeVisible();
    await expect(head.locator(".fg-op")).toBeVisible();
    expect(
      await sameRow(
        page,
        '[data-part=filter-sidebar]:visible [data-section="created_at"] [data-section-toggle]',
        '[data-part=filter-sidebar]:visible [data-section="created_at"] .fg-op',
      ),
    ).toBeLessThan(4);
    await expect(
      section.locator(".fg-filter-body").locator(firstFocusable).first(),
    ).toHaveAttribute("data-option", "today");
  });
});

test.describe("a switch section", () => {
  test("shows its label once, and the switch is named by it", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await page.locator("[data-part=sidebar-add]:visible").click();
    await page.locator('[data-add-filter="in_stock"]').click();
    const section = page.locator('[data-section="in_stock"]');
    await expect(
      section.getByText("In stock only", { exact: true }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("switch", { name: "In stock only" }),
    ).toHaveCount(1);
  });

  test("clicking its text sets the filter, and it has no collapse trigger", async ({
    page,
  }) => {
    await page.goto("/storefront");
    await page.locator("[data-part=sidebar-add]:visible").click();
    await page.locator('[data-add-filter="in_stock"]').click();
    const section = page.locator(
      '[data-part=filter-sidebar]:visible [data-section="in_stock"]',
    );

    await expect(section.locator("[data-section-toggle]")).toHaveCount(0);
    await section.getByText("In stock only", { exact: true }).click();
    await expect(page).toHaveURL(/f\.in_stock\.in=true/);
    await expect(
      page.getByRole("switch", { name: "In stock only" }),
    ).toBeChecked();
    const clear = section.locator('[data-section-clear="in_stock"]');
    await expect(clear).toBeVisible();
    const [clearBox, switchBox] = await Promise.all([
      clear.boundingBox(),
      section.getByRole("switch").boundingBox(),
    ]);
    expect(
      Math.abs(
        clearBox!.y +
          clearBox!.height / 2 -
          (switchBox!.y + switchBox!.height / 2),
      ),
    ).toBeLessThanOrEqual(4);
  });
});

test.describe("the orders toolbar", () => {
  test("at 1280px the search, Sort, Group, Columns and Export share one row", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openGrid(page, "/orders");
    const bar = "[data-part=filter-bar]";
    expect(
      await sameRow(
        page,
        "[data-part=sort-button]",
        "[data-part=columns-menu-trigger]",
      ),
    ).toBeLessThan(4);
    expect(
      await sameRow(page, "[data-part=sort-button]", "[data-export]"),
    ).toBeLessThan(4);
    await expect(
      page.locator(`${bar} [data-part=columns-menu-trigger]`),
    ).toBeVisible();
    await expect(page.locator(`${bar} [data-export]`)).toBeVisible();
  });

  test("at 800px no toolbar control is clipped", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await openGrid(page, "/orders");
    const bar = page.locator("[data-part=filter-bar]");
    const box = await bar.boundingBox();
    for (const control of await bar
      .locator("button, input")
      .filter({ visible: true })
      .all()) {
      const own = await control.boundingBox();
      expect(own && box && own.x >= box.x - 1).toBe(true);
      expect(own && box && own.x + own.width <= box.x + box.width + 1).toBe(
        true,
      );
    }
  });
});

test.describe("one clear button and a square header ring", () => {
  test("the search shows only the library's Clear search, never the native cancel", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const input = page.locator('[data-filter="search"]');
    await input.fill("gift");
    const hidden = await input.evaluate((el) =>
      [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
        .some((rule) => {
          const [base, pseudo] = rule.selectorText.split("::");
          return (
            pseudo === "-webkit-search-cancel-button" &&
            el.matches(base) &&
            rule.style.display === "none"
          );
        }),
    );
    expect(hidden).toBe(true);
    await expect(
      page.getByRole("button", { name: "Clear search" }),
    ).toHaveCount(1);
  });

  test("a header reached by keyboard has a square ring inside its cell", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const total = page.locator('[data-header-sort="total"]');
    await total.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(total).toBeFocused();
    const header = total;
    const ring = await header.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        offset: parseFloat(style.outlineOffset),
        width: parseFloat(style.outlineWidth),
        radius: style.borderTopLeftRadius,
        outline: style.outlineStyle,
      };
    });
    expect(ring.outline).toBe("solid");
    expect(ring.width).toBeGreaterThan(0);
    expect(ring.offset).toBeLessThan(0);
    expect(ring.radius).toBe("0px");
  });
});

test.describe("search as you type", () => {
  test("a pause applies the search with one rows request, and Back removes it whole", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.waitForLoadState("networkidle");
    const watched = await watchUrl(page, ORDERS_ROWS_PATH);
    const input = page.locator('[data-filter="search"]');
    await input.click();
    await input.pressSequentially("mokini mandla", { delay: 40 });
    await expectCount(page, 102);
    await expect(page).toHaveURL(/[?&]q=mokini(\+|%20)mandla/);
    await page.waitForLoadState("networkidle");
    expect(watched.rows).toHaveLength(1);
    expect(await watched.changes()).toHaveLength(1);
    await page.goBack();
    await expect(page).not.toHaveURL(/[?&]q=/);
    await expect(input).toHaveValue("");
  });

  test("a pause mid-word applies the search, and Back skips the half-typed word", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.waitForLoadState("networkidle");
    const input = page.locator('[data-filter="search"]');
    await input.click();
    await input.pressSequentially("mok");
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/[?&]q=mok$/);
    await input.pressSequentially("ini mandla");
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/[?&]q=mokini(\+|%20)mandla$/);
    await page.goBack();
    await expect(page).not.toHaveURL(/[?&]q=/);
    await expect(input).toHaveValue("");
  });

  test("clearing an applied search is its own entry, so Back brings the search back", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.waitForLoadState("networkidle");
    const input = page.locator('[data-filter="search"]');
    await input.click();
    await input.pressSequentially("mokini");
    await expect(page).toHaveURL(/[?&]q=mokini$/);
    await page.locator('[data-filter-clear="search"]').click();
    await expect(page).not.toHaveURL(/[?&]q=/);
    await page.goBack();
    await expect(page).toHaveURL(/[?&]q=mokini$/);
    await expect(input).toHaveValue("mokini");
  });

  test("a search too short shows the hint and sends nothing, and emptying the box clears at once", async ({
    page,
  }) => {
    await openGrid(page, "/orders?q=mokini");
    await page.waitForLoadState("networkidle");
    const watched = await watchUrl(page, ORDERS_ROWS_PATH);
    const input = page.locator('[data-filter="search"]');
    await input.fill("");
    await expect(page).not.toHaveURL(/[?&]q=/);
    await input.pressSequentially("m");
    await expect(page.locator("[data-search-hint]")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(watched.rows).toHaveLength(1);
    await expect(page).not.toHaveURL(/[?&]q=/);
  });
});
