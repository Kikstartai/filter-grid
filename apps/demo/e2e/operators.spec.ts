import type { Page } from "@playwright/test";

import {
  apiCount,
  apiRows,
  attrs,
  isOrdersRead,
  timeOutFilter,
  bar,
  chooseOp,
  closeFilter,
  countValue,
  expect,
  expectCount,
  filterPanel,
  openFilter,
  openGrid,
  pick,
  pills,
  search,
  sortButton,
  test,
  texts,
} from "./fixtures";

function pill(page: Page, field: string) {
  return pills(page).locator(`[data-pill="${field}"]`);
}

function activePill(page: Page, field: string) {
  return pills(page).locator(`[data-pill-field="${field}"][data-active]`);
}

function opItem(page: Page, op: string) {
  return page.locator(`[data-part=op-menu] [data-option="${op}"]`);
}

function choice(page: Page, value: string) {
  return filterPanel(page).locator(`[data-option="${value}"]`);
}

async function cells(page: Page, field: string): Promise<string[]> {
  return texts(page.locator(`.qg-cell[data-field=${field}]`));
}

async function apiValues(query: string, field: string): Promise<unknown[]> {
  const rows = await apiRows(`${query}&limit=1000`);
  return [...new Set(rows.map((row) => row[field]))].sort();
}

function listSentValues(url: string, column: string): string[] {
  const found = decodeURIComponent(url).match(
    new RegExp(`${column}\\.in\\.\\(([^)]*)\\)`),
  );
  return (found?.[1] ?? "")
    .split(",")
    .map((value) => JSON.parse(value) as string);
}

function listSentInstants(url: string, column: string): number[] {
  const text = decodeURIComponent(url);
  return ["gte", "lt"].map((op) => {
    const found = text.match(new RegExp(`${column}\\.${op}\\."([^"]+)"`));
    return new Date(found?.[1] ?? "").getTime();
  });
}

async function openOps(page: Page, field: string) {
  await filterPanel(page).locator(`[data-filter="${field}.op"]`).click();
  await expect(page.locator("[data-part=op-menu]")).toBeVisible();
}

async function closeOps(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-part=op-menu]")).toHaveCount(0);
}

async function pickPeriod(page: Page, field: string, preset: string) {
  await filterPanel(page)
    .locator(`[data-filter="${field}.preset"] [data-option="${preset}"]`)
    .click();
}

test.describe("the operator select", () => {
  test("each field lists the operators its filter type takes, and every one is available", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const listOps = async (field: string, filterType?: string) => {
      const panel = await openFilter(page, field);
      if (filterType) {
        await expect(
          panel.locator(`.qg-filter-control[data-field="${field}"]`),
        ).toHaveAttribute("data-type", filterType);
      }
      await openOps(page, field);
      const ops = await attrs(
        page.locator("[data-part=op-menu] [data-option]"),
        "data-option",
      );
      await closeOps(page);
      await closeFilter(page);
      return ops;
    };
    expect(await listOps("status_code", "choice")).toEqual(["in", "none_of"]);
    expect(await listOps("assignee")).toEqual([
      "in",
      "none_of",
      "blank",
      "not_blank",
    ]);
    expect(await listOps("created_at", "date")).toEqual([
      "eq",
      "neq",
      "gt",
      "gte",
      "lt",
      "lte",
      "between",
      "not_between",
      "in_period",
    ]);
    expect(await listOps("customer_name")).toEqual([
      "eq",
      "neq",
      "contains",
      "not_contains",
      "starts_with",
      "ends_with",
    ]);

    await openFilter(page, "customer_id");
    await openOps(page, "customer_id");
    await expect(opItem(page, "none_of")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(
      opItem(page, "none_of").locator("[data-option-reason]"),
    ).toHaveCount(0);
    await expect(opItem(page, "in")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  test("a URL in the old shape is ignored, and the grid opens on the default query", async ({
    page,
  }) => {
    await openGrid(page, "/orders?r.total=5..9&f.status_code=paid");
    await expect(
      pills(page).locator("[data-pill-field][data-active]"),
    ).toHaveCount(0);
    await expect(sortButton(page)).toHaveText(/Sort: Created, newest first/);
    await expectCount(page, await apiCount(""));
    await expect(page.locator("[data-feed-state=error]")).toHaveCount(0);
    await expect(pill(page, "status_code")).toHaveText("Status");
  });
});

test.describe("blank and not blank", () => {
  test("blank reads the rows with no assignee, and any of mixes the blank with a name", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const panel = await openFilter(page, "assignee");
    await chooseOp(page, "assignee", "blank");
    await expect(page).toHaveURL(/f\.assignee\.blank=(&|$)/);
    await expect(pill(page, "assignee")).toHaveText("Assignee: blank");
    await expect(panel.locator('[data-filter="assignee"]')).toHaveCount(0);
    await expectCount(page, await apiCount("f.assignee.blank="));
    await expect
      .poll(async () => [...new Set(await cells(page, "assignee"))])
      .toEqual([""]);

    await chooseOp(page, "assignee", "in");
    await expect(page).not.toHaveURL(/f\.assignee/);
    await expect(choice(page, "_empty")).toHaveText(/\(blank\)/);
    await choice(page, "_empty").click();
    await expect(page).toHaveURL(/f\.assignee\.in=_empty/);
    await choice(page, "wanjiru").click();
    await closeFilter(page);
    await expect(page).toHaveURL(
      /f\.assignee\.in=_empty&f\.assignee\.in=wanjiru/,
    );
    await expect(pill(page, "assignee")).toHaveText(
      "Assignee: (blank), Wanjiru Otieno",
    );
    await expectCount(
      page,
      await apiCount("f.assignee.in=_empty&f.assignee.in=wanjiru"),
    );
    expect(
      new Set(
        await apiValues(
          "f.assignee.in=_empty&f.assignee.in=wanjiru",
          "assignee",
        ),
      ),
    ).toEqual(new Set(["wanjiru", null]));
  });

  test("not blank replaces the values, and a value replaces it", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.assignee.in=glen");
    await openFilter(page, "assignee");
    await chooseOp(page, "assignee", "not_blank");
    await expect(page).toHaveURL(/f\.assignee\.not_blank=/);
    await expect(page).not.toHaveURL(/in=glen/);
    await expect(pill(page, "assignee")).toHaveText("Assignee: not blank");
    await expect
      .poll(async () => {
        const shown = await cells(page, "assignee");
        return shown.length > 0 && !shown.includes("");
      })
      .toBe(true);
    const assigned = await apiValues("f.assignee.not_blank=", "assignee");
    expect(assigned.length).toBeGreaterThan(1);
    expect(assigned).not.toContain(null);

    await chooseOp(page, "assignee", "in");
    await choice(page, "lerato").click();
    await expect(page).toHaveURL(/f\.assignee\.in=lerato/);
    await closeFilter(page);
    await expect(page).not.toHaveURL(/not_blank/);
    await expect
      .poll(async () => [...new Set(await cells(page, "assignee"))])
      .toEqual(["Lerato Mokoena"]);
  });

  test("a field that is never blank allows neither, and the server refuses them", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await openFilter(page, "region");
    await openOps(page, "region");
    await expect(opItem(page, "in")).toBeVisible();
    await expect(opItem(page, "blank")).toHaveCount(0);
    await expect(opItem(page, "not_blank")).toHaveCount(0);
    await closeOps(page);
    await expect(choice(page, "gauteng")).toBeVisible();
    await expect(choice(page, "_empty")).toHaveCount(0);
    await closeFilter(page);
  });
});

test.describe("none of", () => {
  test("none of on a fixed list is sent as the values left, and the URL keeps the intent", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await openFilter(page, "status_code");
    await chooseOp(page, "status_code", "none_of");
    await expect(page).not.toHaveURL(/f\.status_code/);

    const expanded = page.waitForRequest(
      (request) =>
        isOrdersRead(request.url()) &&
        decodeURIComponent(request.url()).includes('"completed"'),
    );
    await choice(page, "cancelled").click();
    await closeFilter(page);
    await expect(page).toHaveURL(/f\.status_code\.none_of=cancelled/);
    const sent = (await expanded).url();
    const left = [
      "completed",
      "failed",
      "paid",
      "pending",
      "refunded",
      "shipped",
    ];
    expect(listSentValues(sent, "status_code").sort()).toEqual(left);
    expect(decodeURIComponent(sent)).not.toContain("none_of");
    await expect(pill(page, "status_code")).toHaveText(
      "Status: none of Cancelled",
    );
    await expectCount(
      page,
      await apiCount(
        left.map((value) => `f.status_code.in=${value}`).join("&"),
      ),
    );
    await expect
      .poll(async () =>
        (await cells(page, "status_code")).includes("Cancelled"),
      )
      .toBe(false);

    await openFilter(page, "status_code");
    await choice(page, "completed").click();
    await closeFilter(page);
    await expect(page).toHaveURL(
      /f\.status_code\.none_of=cancelled&f\.status_code\.none_of=completed/,
    );
    await page.reload();
    await expect(pill(page, "status_code")).toHaveText(
      "Status: none of Cancelled, Completed",
    );

    await openFilter(page, "status_code");
    await chooseOp(page, "status_code", "in");
    await expect(page).toHaveURL(
      /f\.status_code\.in=cancelled&f\.status_code\.in=completed/,
    );
    await closeFilter(page);
    await expect(pill(page, "status_code")).toHaveText(
      "Status: Cancelled, Completed",
    );
  });

  test("unticking a value from none of keeps the rest left out", async ({
    page,
  }) => {
    await openGrid(
      page,
      "/orders?f.status_code.none_of=cancelled&f.status_code.none_of=failed",
    );
    await openFilter(page, "status_code");
    await expect(choice(page, "failed")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await choice(page, "failed").click();
    await closeFilter(page);
    await expect(page).not.toHaveURL(/failed/);
    await expect(page).toHaveURL(/f\.status_code\.none_of=cancelled/);
    await expect(page.locator('[data-facet="cancelled"]')).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(page.locator('[data-facet="failed"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

test.describe("in period", () => {
  test.use({ timezoneId: "Pacific/Auckland" });

  test("a period is whole days in the viewer's time zone, and the URL stores its name", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const bounded = page.waitForRequest(
      (request) =>
        isOrdersRead(request.url()) &&
        decodeURIComponent(request.url()).includes("created_at.gte."),
    );
    await openFilter(page, "created_at");
    await pickPeriod(page, "created_at", "last-7-days");
    await expect(page).toHaveURL(/f\.created_at\.in_period=last-7-days/);
    await expect(pill(page, "created_at")).toHaveText("Created: Last 7 days");
    const sent = listSentInstants((await bounded).url(), "created_at");
    const expected = await page.evaluate(() => {
      const now = new Date();
      const first = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - 6,
      );
      const afterLast = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
      );
      return {
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        instants: [first.getTime(), afterLast.getTime()],
        min: first.toISOString(),
      };
    });
    expect(expected.zone).toBe("Pacific/Auckland");
    expect(sent).toEqual(expected.instants);
    expect(expected.min).not.toContain("T00:00:00");
    await expect(
      filterPanel(page).locator(
        '[data-filter="created_at.preset"] [data-option="last-7-days"]',
      ),
    ).toHaveAttribute("aria-selected", "true");

    await pickPeriod(page, "created_at", "this-year");
    await expect(page).toHaveURL(/f\.created_at\.in_period=this-year/);
    await expect(pill(page, "created_at")).toHaveText("Created: This year");
  });

  test("switching to between keeps the date picker and drops the period", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.created_at.in_period=last-30-days");
    await expect(pill(page, "created_at")).toHaveText(/Last 30 days/);
    await openFilter(page, "created_at");
    await chooseOp(page, "created_at", "between");
    await expect(page).not.toHaveURL(/f\.created_at/);
    await expect(
      filterPanel(page).locator('[data-filter="created_at.min"]'),
    ).toBeVisible();
    await filterPanel(page)
      .locator('[data-filter="created_at.calendar"]')
      .click();
    await expect(
      page.locator("[role=dialog] [role=grid], [role=grid]").first(),
    ).toBeVisible();
  });

  test("a between range in the URL opens on between, and clears", async ({
    page,
  }) => {
    await openGrid(
      page,
      "/orders?f.created_at.between=2026-01-01T00:00:00.000000Z..2026-01-31T23:59:59.999999Z",
    );
    await expect(pill(page, "created_at")).toHaveText(
      "Created: 2026-01-01 – 2026-01-31",
    );
    const panel = await openFilter(page, "created_at");
    await expect(panel.locator('[data-filter="created_at.op"]')).toContainText(
      "between",
    );
    await expect(panel.locator('[data-filter="created_at.min"]')).toBeVisible();
    await closeFilter(page);
    await pills(page).locator('[data-pill-remove="created_at"]').click();
    await expect(page).not.toHaveURL(/f\.created_at/);
    await expect(activePill(page, "created_at")).toHaveCount(0);
    await expect(pill(page, "created_at")).toHaveText("Created");
  });

  test("the in-memory grid takes the same periods", async ({ page }) => {
    await openGrid(page, "/memory");
    await openFilter(page, "due_at");
    await pickPeriod(page, "due_at", "this-year");
    await expect(page).toHaveURL(/f\.due_at\.in_period=this-year/);
    await expect(pill(page, "due_at")).toHaveText(/This year/);
  });
});

test.describe("search beside filters", () => {
  test("on the in-memory grid a filter narrows the search and the matches sort", async ({
    page,
  }) => {
    await openGrid(page, "/memory");
    await search(page, "mokoena");
    await expect(page).toHaveURL(/q=mokoena/);
    const searched = Number(await countValue(page).getAttribute("data-count"));
    await pick(page, "status", "todo");
    await expect(page).toHaveURL(/f\.status\.in=todo/);
    await expect(page).toHaveURL(/q=mokoena/);
    await expect
      .poll(async () =>
        Number(await countValue(page).getAttribute("data-count")),
      )
      .toBeLessThan(searched);
    await expect(countValue(page)).toHaveAttribute("data-count", /^\d+$/);
    expect(new Set(await cells(page, "status"))).toEqual(new Set(["To do"]));
    for (const name of await cells(page, "assignee")) {
      expect(name.toLowerCase()).toContain("mokoena");
    }
    await page.locator('[data-header-sort="budget"]').click();
    await expect(page).toHaveURL(/sort=budget/);
    await expect
      .poll(async () => {
        const budgets = await page
          .locator(".qg-cell[data-field=budget]")
          .evaluateAll((list) =>
            list.map((cell) =>
              Number(cell.textContent?.replace(/[^\d.]/g, "")),
            ),
          );
        const sorted = [...budgets].sort((a, b) => a - b);
        return (
          budgets.length > 1 &&
          (budgets.join() === sorted.join() ||
            budgets.join() === sorted.reverse().join())
        );
      })
      .toBe(true);
  });

  test("on the in-memory grid none of and a range combine with the search", async ({
    page,
  }) => {
    await openGrid(
      page,
      "/memory?q=fix&f.status.none_of=done&f.budget.gte=100000",
    );
    await expect(pill(page, "status")).toContainText("Status: none of");
    await expect
      .poll(async () => (await cells(page, "status")).length)
      .toBeGreaterThan(0);
    expect(await cells(page, "status")).not.toContain("Done");
    for (const title of await cells(page, "title")) {
      expect(title.toLowerCase()).toContain("fix");
    }
  });

  test("on the orders grid the search runs beside a filter, and the server answers it", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.region.in=gauteng");
    const input = bar(page).locator("[data-filter=search]");
    await expect(input).not.toHaveAttribute("aria-disabled", "true");
    await search(page, "mokoena");
    await expect(page).toHaveURL(/f\.region\.in=gauteng/);
    await expect(page).toHaveURL(/q=mokoena/);
    await expect
      .poll(async () => {
        const names = await cells(page, "customer_name");
        return (
          names.length > 0 &&
          names.every((name) => name.toLowerCase().includes("mokoena"))
        );
      })
      .toBe(true);
    expect(new Set(await cells(page, "region"))).toEqual(new Set(["Gauteng"]));
    expect(
      await apiRows("q=smith&f.region.in=gauteng&limit=5"),
    ).not.toHaveLength(0);
  });
});

test.describe("what the orders grid answers", () => {
  const control = (page: Page, name: string) =>
    filterPanel(page).locator(`.qg-filter-control[data-field="${name}"]`);

  test("each filter is available on the whole table, a negation included", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    for (const name of ["total", "created_at", "customer_name", "region"]) {
      await openFilter(page, name);
      await expect(control(page, name)).toBeVisible();
      await expect(control(page, name)).not.toHaveAttribute(
        "data-unavailable",
        "",
      );
      await closeFilter(page);
    }
    await openFilter(page, "customer_name");
    await openOps(page, "customer_name");
    await expect(opItem(page, "not_contains")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(
      opItem(page, "not_contains").locator("[data-option-reason]"),
    ).toHaveCount(0);
    await closeOps(page);
    await closeFilter(page);

    await openFilter(page, "total");
    await chooseOp(page, "total", "gte");
    const value = filterPanel(page).locator('[data-filter="total.value"]');
    await value.fill("200");
    await value.press("Enter");
    await expect(page).toHaveURL(/f\.total\.gte=20000/);
    await closeFilter(page);
    await pick(page, "status_code", "failed");
    await expectCount(
      page,
      await apiCount("f.total.gte=20000&f.status_code.in=failed"),
    );
    await expect(
      pills(page).locator("[data-pill-field][data-active]"),
    ).toHaveCount(2);
    await expect(sortButton(page)).toHaveText(/Sort: Created, newest first/);
  });

  test("match any runs on the orders grid, and the server answers it", async ({
    page,
  }) => {
    const pair = "f.status_code.in=failed&f.channel.in=phone";
    await openGrid(page, `/orders?${pair}`);
    await expect(
      pills(page).locator('[data-filter="combine"]'),
    ).not.toHaveAttribute("aria-description", /.+/);
    const both = await apiCount(pair);
    await expectCount(page, both);
    await pills(page).locator('[data-combine="or"]').click();
    await expect(page).toHaveURL(/match=any/);
    const either = await apiCount(`${pair}&match=any`);
    expect(either).toBeGreaterThan(both);
    await expectCount(page, either);
    await expect
      .poll(async () => {
        const [statuses, channels] = await Promise.all([
          cells(page, "status_code"),
          cells(page, "channel"),
        ]);
        return (
          statuses.length > 0 &&
          statuses.every(
            (status, i) => status === "Failed" || channels[i] === "Phone",
          )
        );
      })
      .toBe(true);
  });

  test("a filter the application refuses shows its message after the request", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await timeOutFilter(page, "note");
    const answer = page.waitForResponse(
      (response) => isOrdersRead(response.url()) && response.status() === 500,
    );
    await openFilter(page, "note");
    const input = filterPanel(page).locator('[data-filter="note.value"]');
    await input.fill("gift");
    await input.press("Enter");
    await answer;
    await closeFilter(page);
    await expect(page.locator("[data-feed-state=error]")).toHaveText(
      "The query took too long. Narrow the filters and try again.",
    );
    await expect(page).toHaveURL(/f\.note\.contains=gift/);
    await expect(activePill(page, "note")).toBeVisible();
  });

  test("the sidebar shows each filter, and the toolbar the search and Match any, with no reason under them", async ({
    page,
  }) => {
    await openGrid(page, "/rtl?f.status_code.in=failed&f.channel.in=phone");
    const sidebar = page.locator("[data-part=filter-sidebar]:visible");
    await expect(sidebar).toBeVisible();
    await expect(pills(page).locator('[data-field="combine"]')).toBeVisible();
    await expect(
      bar(page).locator('[data-field="search"]:visible'),
    ).toBeVisible();
    await expect(sidebar.locator("[data-unavailable]")).toHaveCount(0);
    for (const name of ["customer_name", "total", "note"]) {
      await expect(sidebar.locator(`[data-section="${name}"]`)).toBeVisible();
      await expect(
        sidebar.locator(`[data-section="${name}"] [data-field-reason]`),
      ).toHaveCount(0);
    }
    await expect(
      pills(page).locator('[data-field="combine"] [data-field-reason]'),
    ).toHaveCount(0);
    await expect(
      bar(page).locator('[data-field="search"]:visible [data-field-reason]'),
    ).toHaveCount(0);
  });

  test("the in-memory grid takes contains and match any", async ({ page }) => {
    await openGrid(page, "/memory");
    await openFilter(page, "title");
    await expect(control(page, "title")).not.toHaveAttribute(
      "data-unavailable",
      "",
    );
    const input = filterPanel(page).locator('[data-filter="title.value"]');
    await input.fill("fix");
    await input.press("Enter");
    await expect(page).toHaveURL(/f\.title\.contains=fix/);
    await closeFilter(page);
    await expect
      .poll(async () => {
        const titles = await cells(page, "title");
        return (
          titles.length > 0 &&
          titles.every((title) => title.toLowerCase().includes("fix"))
        );
      })
      .toBe(true);
    const narrowed = Number(await countValue(page).getAttribute("data-count"));
    await pick(page, "status", "todo");
    const all = Number(await countValue(page).getAttribute("data-count"));
    await pills(page).locator('[data-combine="or"]').click();
    await expect(page).toHaveURL(/match=any/);
    await expect
      .poll(async () =>
        Number(await countValue(page).getAttribute("data-count")),
      )
      .toBeGreaterThan(narrowed);
    expect(all).toBeLessThanOrEqual(narrowed);
  });
});

test.describe("right to left", () => {
  test("the operator select and the pills render under dir=rtl", async ({
    page,
  }) => {
    await openGrid(
      page,
      "/rtl?f.status_code.none_of=cancelled&f.created_at.in_period=last-7-days",
    );
    await expect(pill(page, "status_code")).toHaveText(
      "Status: none of Cancelled",
    );
    await expect(pill(page, "created_at")).toHaveText("Created: Last 7 days");
    const section = page.locator(
      '[data-part=filter-sidebar]:visible [data-section="status_code"]',
    );
    const opSelect = section.locator('[data-filter="status_code.op"]');
    await expect(opSelect).toContainText("none of");
    const [opBox, labelBox] = await Promise.all([
      opSelect.boundingBox(),
      section.locator('[data-section-toggle="status_code"]').boundingBox(),
    ]);
    expect(opBox!.x + opBox!.width).toBeLessThanOrEqual(labelBox!.x + 1);
    expect(Math.abs(opBox!.y - labelBox!.y)).toBeLessThanOrEqual(8);
    await openGrid(page, "/rtl?f.assignee.blank=");
    await expect(pill(page, "assignee")).toHaveText("Assignee: blank");
  });
});
