import type { Page } from "@playwright/test";

import {
  apiCount,
  attrs,
  chooseOp,
  closeFilter,
  countValue,
  expect,
  expectCount,
  filterPanel,
  loaded,
  openFilter,
  openGrid,
  pick,
  pills,
  test,
  texts,
} from "./fixtures";

function pill(page: Page, field: string) {
  return pills(page).locator(`[data-pill="${field}"]`);
}

function opItem(page: Page, op: string) {
  return page.locator(`[data-part=op-menu] [data-option="${op}"]`);
}

function inPanel(page: Page, selector: string) {
  return filterPanel(page).locator(selector);
}

async function cells(page: Page, field: string): Promise<string[]> {
  return texts(page.locator(`.qg-cell[data-field=${field}]`));
}

async function count(page: Page): Promise<number> {
  return Number(await countValue(page).getAttribute("data-count"));
}

async function expectApiCount(page: Page, query: string) {
  await expectCount(page, await apiCount(query));
}

async function openOps(page: Page, field: string) {
  await inPanel(page, `[data-filter="${field}.op"]`).click();
  await expect(page.locator("[data-part=op-menu]")).toBeVisible();
}

async function fillValue(page: Page, field: string, text: string) {
  const input = inPanel(page, `[data-filter="${field}.value"]`);
  await input.fill(text);
  await input.press("Enter");
}

test.describe("a text filter with an index of its own", () => {
  test("contains pages the whole table in order", async ({ page }) => {
    await openGrid(page, "/orders");
    await openFilter(page, "customer_name");
    await expect(
      inPanel(page, '.qg-filter-control[data-field="customer_name"]'),
    ).toHaveAttribute("data-type", "text");
    await expect(
      inPanel(page, '[data-filter="customer_name.op"]'),
    ).toContainText("contains");
    await fillValue(page, "customer_name", "mokoena");
    await expect(page).toHaveURL(/f\.customer_name\.contains=mokoena/);
    await closeFilter(page);
    await expect(pill(page, "customer_name")).toHaveText(
      "Customer name: contains “mokoena”",
    );
    await expect(page.locator("[data-feed-state=error]")).toHaveCount(0);
    await expect(loaded(page)).toBeAttached();
    const names = await cells(page, "customer_name");
    expect(names.length).toBeGreaterThan(0);
    for (const shown of names) {
      expect(shown.toLowerCase()).toContain("mokoena");
    }
    await expectApiCount(page, "f.customer_name.contains=mokoena");
  });

  test("takes starts with, ends with, equals and the negations alike", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await openFilter(page, "customer_name");
    await openOps(page, "customer_name");
    for (const op of ["eq", "neq", "not_contains"]) {
      await expect(opItem(page, op)).not.toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(
        opItem(page, op).locator("[data-option-reason]"),
      ).toHaveCount(0);
    }
    await opItem(page, "starts_with").click();
    await fillValue(page, "customer_name", "Zan");
    await expect(page).toHaveURL(/f\.customer_name\.starts_with=Zan/);
    await expect(pill(page, "customer_name")).toHaveText(
      "Customer name: starts with “Zan”",
    );
    await expect(loaded(page)).toBeAttached();
    for (const shown of await cells(page, "customer_name")) {
      expect(shown.toLowerCase().startsWith("zan")).toBe(true);
    }

    await chooseOp(page, "customer_name", "ends_with");
    await expect(page).toHaveURL(/f\.customer_name\.ends_with=Zan/);
    await fillValue(page, "customer_name", "ena");
    await expect(page).toHaveURL(/f\.customer_name\.ends_with=ena/);
    await expect(loaded(page)).toBeAttached();
    for (const shown of await cells(page, "customer_name")) {
      expect(shown.toLowerCase().endsWith("ena")).toBe(true);
    }

    await chooseOp(page, "customer_name", "not_contains");
    await fillValue(page, "customer_name", "mokoena");
    await expect(page).toHaveURL(/f\.customer_name\.not_contains=mokoena/);
    await closeFilter(page);
    await expect(pill(page, "customer_name")).toHaveText(
      "Customer name: not contains “mokoena”",
    );
    await expect
      .poll(async () => {
        const names = await cells(page, "customer_name");
        return (
          names.length > 0 &&
          names.every((name) => !name.toLowerCase().includes("mokoena"))
        );
      })
      .toBe(true);
  });

  test("a second filter on the same field, from the URL, narrows it further", async ({
    page,
  }) => {
    const first = "f.status_code.in=failed&f.customer_name.contains=mokoena";
    const second = `${first}&f.customer_name.starts_with=L`;
    await openGrid(page, `/orders?${second}`);
    await expect(pill(page, "customer_name")).toHaveText(
      "Customer name: contains “mokoena”, starts with “L”",
    );
    const one = await apiCount(first);
    const both = await apiCount(second);
    expect(both).toBeLessThan(one);
    await expectApiCount(page, second);
    for (const name of await cells(page, "customer_name")) {
      expect(name.toLowerCase()).toContain("mokoena");
      expect(name.toLowerCase().startsWith("l")).toBe(true);
    }
    await openFilter(page, "customer_name");
    await expect(
      inPanel(page, '[data-filter="customer_name.value"]'),
    ).toHaveValue("mokoena");
    await inPanel(page, '[data-filter-clear="customer_name"]').click();
    await expect(page).not.toHaveURL(/customer_name\.contains/);
    await expect(page).toHaveURL(/f\.customer_name\.starts_with=L/);
    await expect(
      inPanel(page, '[data-filter="customer_name.op"]'),
    ).toContainText("starts with");
    await expect(
      inPanel(page, '[data-filter="customer_name.value"]'),
    ).toHaveValue("L");
    await closeFilter(page);
    await expect(pill(page, "customer_name")).toHaveText(
      "Customer name: starts with “L”",
    );
  });
});

test.describe("comparisons and ranges, on the server", () => {
  test("greater than leaves the bound out, between keeps it, and not between leaves the range out", async ({
    page,
  }) => {
    const failed = "f.status_code.in=failed";
    await openGrid(page, `/orders?${failed}`);
    await openFilter(page, "total");
    await expect(inPanel(page, '[data-filter="total.op"]')).toContainText(
      "between",
    );
    await chooseOp(page, "total", "gt");
    await fillValue(page, "total", "200");
    await expect(page).toHaveURL(/f\.total\.gt=20000/);
    await expect(pill(page, "total")).toHaveText(
      /^Total: greater than R\s200,00$/,
    );
    const over = await apiCount(`${failed}&f.total.gt=20000`);
    const from = await apiCount(`${failed}&f.total.gte=20000`);
    expect(over).toBeLessThanOrEqual(from);
    await expectApiCount(page, `${failed}&f.total.gt=20000`);

    await chooseOp(page, "total", "between");
    const min = inPanel(page, '[data-filter="total.min"]');
    const max = inPanel(page, '[data-filter="total.max"]');
    await min.fill("100");
    await min.press("Enter");
    await max.fill("900");
    await max.press("Enter");
    await expect(page).toHaveURL(/f\.total\.between=10000\.\.90000/);
    await expect(pill(page, "total")).toHaveText(
      /^Total: R\s100,00 – R\s900,00$/,
    );
    const inside = await apiCount(`${failed}&f.total.between=10000..90000`);
    await expectApiCount(page, `${failed}&f.total.between=10000..90000`);

    await openOps(page, "total");
    await expect(opItem(page, "not_between")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(
      opItem(page, "not_between").locator("[data-option-reason]"),
    ).toHaveCount(0);
    await opItem(page, "not_between").click();
    await expect(page).toHaveURL(/f\.total\.not_between=10000\.\.90000/);
    await closeFilter(page);
    const outside = await apiCount(
      `${failed}&f.total.not_between=10000..90000`,
    );
    expect(outside).toBeGreaterThan(0);
    expect(inside + outside).toBe(await apiCount(failed));
    await expectApiCount(page, `${failed}&f.total.not_between=10000..90000`);
    for (const shown of await cells(page, "total")) {
      const cents = Number(shown.replace(/\D/g, ""));
      expect(cents < 10000 || cents > 90000).toBe(true);
    }
  });

  test("a date takes one day as a between of that day, and the index answers it on the sort", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await openFilter(page, "created_at");
    await chooseOp(page, "created_at", "between");
    await expect(inPanel(page, '[data-filter="created_at.min"]')).toBeVisible();
    await expect(inPanel(page, '[data-filter="created_at.max"]')).toBeVisible();
    const day = "f.created_at.between=2026-01-10..2026-01-10";
    await openGrid(page, `/orders?${day}`);
    await expect(pill(page, "created_at")).toHaveText(
      "Created: 2026-01-10 – 2026-01-10",
    );
    await openFilter(page, "created_at");
    await expect(inPanel(page, '[data-filter="created_at.op"]')).toContainText(
      "between",
    );
    await closeFilter(page);
    await expectApiCount(page, day);
  });
});

test.describe("the filter types, in memory", () => {
  test("a boolean, an array, and a decimal each filter the rows", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    const all = await count(page);

    await pick(page, "blocked", "true");
    await expect(pill(page, "blocked")).toHaveText("Blocked: Yes");
    const blocked = await count(page);
    expect(blocked).toBeGreaterThan(0);
    expect(blocked).toBeLessThan(all);
    for (const cell of await cells(page, "blocked")) {
      expect(cell).toBe("Yes");
    }

    await openFilter(page, "labels");
    await expect(
      inPanel(page, '.qg-filter-control[data-field="labels"]'),
    ).toHaveAttribute("data-type", "array");
    await inPanel(page, '[data-option="bug"]').click();
    await expect(page).toHaveURL(/f\.labels\.in=bug/);
    await inPanel(page, '[data-option="urgent"]').click();
    await expect(page).toHaveURL(/f\.labels\.in=urgent/);
    await closeFilter(page);
    await expect(pill(page, "labels")).toHaveText("Labels: Bug, Urgent");
    await expect
      .poll(async () => {
        const labels = await attrs(
          page.locator(".qg-cell[data-field=labels] .qg-list-cell"),
          "title",
        );
        return (
          labels.length > 0 && labels.every((label) => /Bug|Urgent/.test(label))
        );
      })
      .toBe(true);
    const either = await count(page);
    expect(either).toBeLessThan(blocked);

    await openFilter(page, "labels");
    await chooseOp(page, "labels", "all_of");
    await expect(page).toHaveURL(
      /f\.labels\.all_of=bug&f\.labels\.all_of=urgent/,
    );
    await closeFilter(page);
    await expect
      .poll(async () => {
        const labels = await attrs(
          page.locator(".qg-cell[data-field=labels] .qg-list-cell"),
          "title",
        );
        return (
          labels.length > 0 &&
          labels.every(
            (label) => label.includes("Bug") && label.includes("Urgent"),
          )
        );
      })
      .toBe(true);
    expect(await count(page)).toBeLessThanOrEqual(either);

    await pills(page).locator('[data-pill-remove="labels"]').click();
    await expect(page).not.toHaveURL(/f\.labels/);
    await pills(page).locator('[data-pill-remove="blocked"]').click();
    await expect(countValue(page)).toHaveAttribute("data-count", String(all));

    await openFilter(page, "labels");
    await chooseOp(page, "labels", "blank");
    await expect(page).toHaveURL(/f\.labels\.blank=/);
    await closeFilter(page);
    await expect(pill(page, "labels")).toHaveText("Labels: blank");
    await expect
      .poll(async () => [...new Set(await cells(page, "labels"))])
      .toEqual([""]);
    await pills(page).locator('[data-pill-remove="labels"]').click();
    await expect(page).not.toHaveURL(/f\.labels/);

    await openFilter(page, "rate");
    await chooseOp(page, "rate", "lt");
    await fillValue(page, "rate", "50.5");
    await expect(page).toHaveURL(/f\.rate\.lt=50\.5/);
    await closeFilter(page);
    await expect(pill(page, "rate")).toHaveText("Rate: less than 50.5");
    await expect
      .poll(async () => {
        const rates = await cells(page, "rate");
        return rates.length > 0 && rates.every((item) => Number(item) < 50.5);
      })
      .toBe(true);
  });

  test("a date field reads one day, on or after, on or before, blank and not blank from the URL", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    const all = await count(page);
    await openGrid(page, "/memory?f.start_on.between=2026-11-20..2026-11-20");
    await expect(pill(page, "start_on")).toHaveText(
      "Start: 2026-11-20 – 2026-11-20",
    );
    await openFilter(page, "start_on");
    await expect(inPanel(page, '[data-filter="start_on.op"]')).toContainText(
      "between",
    );
    await expect(inPanel(page, '[data-filter="start_on.min"]')).toBeVisible();
    await closeFilter(page);
    const on = await count(page);
    expect(on).toBeGreaterThan(0);
    for (const start of await cells(page, "start_on")) {
      expect(start).toBe("Nov 20, 2026");
    }
    await openGrid(page, "/memory?f.start_on.gte=2026-11-21");
    await expect(pill(page, "start_on")).toHaveText(
      "Start: on or after 2026-11-21",
    );
    const after = await count(page);
    await openGrid(page, "/memory?f.start_on.lte=2026-11-19");
    await expect(pill(page, "start_on")).toHaveText(
      "Start: on or before 2026-11-19",
    );
    const before = await count(page);

    await openGrid(page, "/memory?f.start_on.blank=");
    await expect(pill(page, "start_on")).toHaveText("Start: blank");
    const blank = await count(page);
    expect(blank).toBeGreaterThan(0);
    expect(on + after + before + blank).toBe(all);
    await openGrid(page, "/memory?f.start_on.not_blank=");
    expect(blank + (await count(page))).toBe(all);
  });

  test("two text filters on one field, each with its own operator, in one pill", async ({
    page,
  }) => {
    await openGrid(page, "/memory?f.title.starts_with=fix");
    await expect(pill(page, "title")).toHaveText("Title: starts with “fix”");
    await openFilter(page, "title");
    await expect(inPanel(page, '[data-filter="title.op"]')).toContainText(
      "starts with",
    );
    await expect(inPanel(page, '[data-filter="title.value"]')).toHaveValue(
      "fix",
    );
    await closeFilter(page);
    await openGrid(
      page,
      "/memory?f.title.starts_with=fix&f.title.not_contains=login",
    );
    await expect(pill(page, "title")).toHaveText(/^Title: [^,]+, [^,]+$/);
    await expect(pill(page, "title")).toContainText("not contains “login”");
    await expect(pill(page, "title")).toContainText("starts with “fix”");
    await expect
      .poll(async () => {
        const titles = await cells(page, "title");
        return (
          titles.length > 0 &&
          titles.every(
            (title) =>
              title.toLowerCase().startsWith("fix") &&
              !title.toLowerCase().includes("login"),
          )
        );
      })
      .toBe(true);
  });
});
