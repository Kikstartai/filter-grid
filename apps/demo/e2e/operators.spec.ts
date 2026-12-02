import type { Page } from "@playwright/test";

import {
  apiCount,
  bar,
  countValue,
  expect,
  expectCount,
  openGrid,
  pick,
  search,
  test,
  texts,
} from "./fixtures";

const ORDERS = 10000;

function chip(page: Page, id: string) {
  return page.locator(`[data-chip="${id}"]`);
}

function option(page: Page, value: string) {
  return page.locator(`[data-option="${value}"]:visible`);
}

async function cells(page: Page, field: string): Promise<string[]> {
  return texts(page.locator(`.qg-cell[data-field=${field}]`));
}

async function apiValues(
  page: Page,
  query: string,
  field: string,
): Promise<unknown[]> {
  const response = await page.request.get(`/api/orders?${query}&limit=1000`);
  expect(response.status()).toBe(200);
  const { rows } = (await response.json()) as {
    rows: Record<string, unknown>[];
  };
  return [...new Set(rows.map((row) => row[field]))].sort();
}

async function chooseOp(page: Page, field: string, op: string) {
  await bar(page).locator(`[data-filter="${field}.op"]`).click();
  await option(page, op).click();
}

async function pickPeriod(page: Page, field: string, preset: string) {
  await bar(page).locator(`[data-filter="${field}.preset"]`).click();
  await option(page, preset).click();
}

test.describe("the operator select", () => {
  test("each field lists the operators its filter type takes, and every one is available", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    const listOps = async (field: string) => {
      await bar(page).locator(`[data-filter="${field}.op"]`).click();
      const ops = await page
        .locator("[data-option]:visible")
        .evaluateAll((list) =>
          list.map((item) => item.getAttribute("data-option")),
        );
      await page.keyboard.press("Escape");
      return ops;
    };
    await expect(
      bar(page).locator('[data-field="status_code"]'),
    ).toHaveAttribute("data-type", "choice");
    expect(await listOps("status_code")).toEqual(["any_of", "none_of"]);
    expect(await listOps("assignee")).toEqual([
      "any_of",
      "none_of",
      "blank",
      "not_blank",
    ]);
    await expect(
      bar(page).locator('[data-field="created_at"]'),
    ).toHaveAttribute("data-type", "date");
    expect(await listOps("created_at")).toEqual([
      "equals",
      "not_equals",
      "greater_than",
      "greater_or_equal",
      "less_than",
      "less_or_equal",
      "between",
      "not_between",
      "in_period",
    ]);
    expect(await listOps("customer_name")).toEqual([
      "equals",
      "not_equals",
      "contains",
      "not_contains",
      "starts_with",
      "ends_with",
    ]);

    await bar(page).locator('[data-filter="customer_id.op"]').click();
    await expect(option(page, "none_of")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(
      option(page, "none_of").locator("[data-option-reason]"),
    ).toHaveCount(0);
    await expect(option(page, "any_of")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  test("a URL in the old shape is ignored, and the grid opens on the default query", async ({
    page,
  }) => {
    await openGrid(page, "/orders?r.total=5..9&f.status_code=paid");
    await expect(page.locator("[data-chip]")).toHaveCount(1);
    await expect(chip(page, "sort")).toBeVisible();
    await expectCount(page, ORDERS);
    await expect(page.locator("[data-feed-state=error]")).toHaveCount(0);
    await expect(
      bar(page).locator('[data-filter="status_code"]'),
    ).not.toContainText("Paid");
  });
});

test.describe("blank and not blank", () => {
  test("blank reads the rows with no assignee, and any of mixes the blank with a name", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await chooseOp(page, "assignee", "blank");
    await expect(page).toHaveURL(/f\.assignee\.blank=(&|$)/);
    await expect(chip(page, "filter:assignee:blank")).toHaveText(
      "Assignee blank",
    );
    await expect(bar(page).locator('[data-filter="assignee"]')).toHaveCount(0);
    await expectCount(
      page,
      Math.min(await apiCount(page, "f.assignee.blank="), 10000),
      "capped",
    );
    await expect
      .poll(async () => [...new Set(await cells(page, "assignee"))])
      .toEqual([""]);

    await chooseOp(page, "assignee", "any_of");
    await expect(page).not.toHaveURL(/f\.assignee/);
    await bar(page).locator('[data-filter="assignee"]').click();
    await page.getByRole("option", { name: "(blank)", exact: true }).click();
    await expect(page).toHaveURL(/f\.assignee\.any_of=_empty/);
    await option(page, "wanjiru").click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(
      /f\.assignee\.any_of=_empty&f\.assignee\.any_of=wanjiru/,
    );
    await expect(
      chip(page, "filter:assignee:any_of").locator(".qg-chip-value"),
    ).toHaveText(["(blank)", "Wanjiru Otieno"]);
    await expect(chip(page, "filter:assignee:any_of")).toContainText(
      "Assignee any of:",
    );
    await expectCount(page, 10000, "capped");
    expect(
      new Set(
        await apiValues(
          page,
          "f.assignee.any_of=_empty&f.assignee.any_of=wanjiru",
          "assignee",
        ),
      ),
    ).toEqual(new Set(["wanjiru", null]));
  });

  test("not blank replaces the values, and a value replaces it", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.assignee.any_of=glen");
    await chooseOp(page, "assignee", "not_blank");
    await expect(page).toHaveURL(/f\.assignee\.not_blank=/);
    await expect(page).not.toHaveURL(/any_of=glen/);
    await expect(chip(page, "filter:assignee:not_blank")).toHaveText(
      "Assignee not blank",
    );
    await expect
      .poll(async () => {
        const shown = await cells(page, "assignee");
        return shown.length > 0 && !shown.includes("");
      })
      .toBe(true);
    const assigned = await apiValues(page, "f.assignee.not_blank=", "assignee");
    expect(assigned.length).toBeGreaterThan(1);
    expect(assigned).not.toContain(null);

    await chooseOp(page, "assignee", "any_of");
    await pick(page, "assignee", "lerato");
    await expect(page).not.toHaveURL(/not_blank/);
    await expect
      .poll(async () => [...new Set(await cells(page, "assignee"))])
      .toEqual(["Lerato Mokoena"]);
  });

  test("a field that is never blank allows neither, and the server refuses them", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await bar(page).locator('[data-filter="region.op"]').click();
    await expect(option(page, "any_of")).toBeVisible();
    await expect(option(page, "blank")).toHaveCount(0);
    await expect(option(page, "not_blank")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await bar(page).locator('[data-filter="region"]').click();
    await expect(option(page, "gauteng")).toBeVisible();
    await expect(
      page.getByRole("option", { name: "(blank)", exact: true }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    const refused = await page.request.get("/api/orders?f.region.blank=");
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: "invalid_op",
      params: { field: "region", op: "blank" },
    });
    const blankRegion = await page.request.get(
      "/api/orders?f.region.any_of=_empty",
    );
    expect(blankRegion.status()).toBe(400);
  });
});

test.describe("none of", () => {
  test("none of on a fixed list is sent as the values left, and the URL keeps the intent", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await chooseOp(page, "status_code", "none_of");
    await expect(page).not.toHaveURL(/f\.status_code/);

    const expanded = page.waitForRequest(
      (request) =>
        request.url().includes("/api/orders?") &&
        request.url().includes("f.status_code.any_of=completed"),
    );
    await bar(page).locator('[data-filter="status_code"]').click();
    await option(page, "cancelled").click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/f\.status_code\.none_of=cancelled/);
    const sent = new URL((await expanded).url()).searchParams;
    expect(sent.getAll("f.status_code.any_of").sort()).toEqual([
      "completed",
      "failed",
      "paid",
      "pending",
      "refunded",
      "shipped",
    ]);
    expect(sent.has("f.status_code.none_of")).toBe(false);
    await expect(chip(page, "filter:status_code:none_of")).toContainText(
      "Status none of:",
    );
    await expect(chip(page, "filter:status_code:none_of")).toContainText(
      "Cancelled",
    );
    await expectCount(page, ORDERS);
    await expect
      .poll(async () =>
        (await cells(page, "status_code")).includes("Cancelled"),
      )
      .toBe(false);

    await bar(page).locator('[data-filter="status_code"]').click();
    await option(page, "completed").click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(
      /f\.status_code\.none_of=cancelled&f\.status_code\.none_of=completed/,
    );
    await page.reload();
    await expect(chip(page, "filter:status_code:none_of")).toBeVisible();
    await expect(
      chip(page, "filter:status_code:none_of").locator(".qg-chip-value"),
    ).toHaveCount(2);

    await chooseOp(page, "status_code", "any_of");
    await expect(page).toHaveURL(
      /f\.status_code\.any_of=cancelled&f\.status_code\.any_of=completed/,
    );
    await expect(chip(page, "filter:status_code:any_of")).toContainText(
      "Status any of:",
    );
  });

  test("removing a value from a none of chip keeps the rest left out", async ({
    page,
  }) => {
    await openGrid(
      page,
      "/orders?f.status_code.none_of=cancelled&f.status_code.none_of=failed",
    );
    await page
      .locator(
        '[data-chip-remove="filter:status_code:none_of"][data-chip-value="failed"]',
      )
      .click();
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

  test("the server never sees none of on a fixed list, or a period", async ({
    page,
  }) => {
    for (const query of [
      "f.status_code.none_of=cancelled",
      "f.created_at.in_period=last-7-days",
    ]) {
      const refused = await page.request.get(`/api/orders?${query}`);
      expect(refused.status()).toBe(400);
      const body = (await refused.json()) as { error: string; code: string };
      expect(body.error).toBe("invalid_value");
      expect(body.code).toBe("literal_required");
    }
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
        request.url().includes("/api/orders?") &&
        request.url().includes("f.created_at.between="),
    );
    await pickPeriod(page, "created_at", "last-7-days");
    await expect(page).toHaveURL(/f\.created_at\.in_period=last-7-days/);
    await expect(chip(page, "filter:created_at:in_period")).toHaveText(
      "Created in period Last 7 days",
    );
    const sent = new URL((await bounded).url()).searchParams.get(
      "f.created_at.between",
    );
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
        min: first.toISOString(),
        max: new Date(afterLast.getTime() - 1)
          .toISOString()
          .replace(".999Z", ".999999Z"),
      };
    });
    expect(expected.zone).toBe("Pacific/Auckland");
    expect(sent).toBe(`${expected.min}..${expected.max}`);
    expect(expected.min).not.toContain("T00:00:00");
    await expect(
      bar(page).locator('[data-filter="created_at.min"]'),
    ).toHaveCount(0);

    await pickPeriod(page, "created_at", "this-year");
    await expect(page).toHaveURL(/f\.created_at\.in_period=this-year/);
    await expect(chip(page, "filter:created_at:in_period")).toHaveText(
      "Created in period This year",
    );
  });

  test("switching to between shows the date picker and drops the period", async ({
    page,
  }) => {
    await openGrid(page, "/orders?f.created_at.in_period=last-30-days");
    await expect(chip(page, "filter:created_at:in_period")).toHaveText(
      /Last 30 days/,
    );
    await chooseOp(page, "created_at", "between");
    await expect(page).not.toHaveURL(/f\.created_at/);
    await expect(
      bar(page).locator('[data-filter="created_at.preset"]'),
    ).toHaveCount(0);
    await expect(
      bar(page).locator('[data-filter="created_at.min"]'),
    ).toBeVisible();
    await bar(page).locator('[data-filter="created_at.calendar"]').click();
    await expect(
      page.locator("[role=dialog], [role=grid]").first(),
    ).toBeVisible();
  });

  test("a between range in the URL opens on between, and clears", async ({
    page,
  }) => {
    await openGrid(
      page,
      "/orders?f.created_at.between=2026-01-01T00:00:00.000000Z..2026-01-31T23:59:59.999999Z",
    );
    await expect(
      bar(page).locator('[data-filter="created_at.op"]'),
    ).toContainText("between");
    await expect(
      bar(page).locator('[data-filter="created_at.min"]'),
    ).toBeVisible();
    await expect(chip(page, "filter:created_at:between")).toHaveText(
      "Created between 2026-01-01 and 2026-01-31",
    );
    await page
      .locator('[data-chip-remove="filter:created_at:between"]')
      .click();
    await expect(page).not.toHaveURL(/f\.created_at/);
    await expect(chip(page, "filter:created_at:between")).toHaveCount(0);
  });

  test("the in-memory grid takes the same periods", async ({ page }) => {
    await openGrid(page, "/memory");
    await pickPeriod(page, "due_at", "this-year");
    await expect(page).toHaveURL(/f\.due_at\.in_period=this-year/);
    await expect(chip(page, "filter:due_at:in_period")).toHaveText(/This year/);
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
    await expect(page).toHaveURL(/f\.status\.any_of=todo/);
    await expect(page).toHaveURL(/q=mokoena/);
    await expect
      .poll(async () =>
        Number(await countValue(page).getAttribute("data-count")),
      )
      .toBeLessThan(searched);
    await expect(countValue(page)).toHaveAttribute(
      "data-count-source",
      "exact",
    );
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
      "/memory?q=fix&f.status.none_of=done&f.budget.greater_or_equal=100000",
    );
    await expect(chip(page, "filter:status:none_of")).toContainText(
      "Status none of:",
    );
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
    await openGrid(page, "/orders?f.region.any_of=gauteng");
    const input = bar(page).locator("[data-filter=search]");
    await expect(input).not.toHaveAttribute("aria-disabled", "true");
    await search(page, "mokoena");
    await expect(page).toHaveURL(/f\.region\.any_of=gauteng/);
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
    const answered = await page.request.get(
      "/api/orders?q=smith&f.region.any_of=gauteng&limit=5",
    );
    expect(answered.status()).toBe(200);
  });
});

test.describe("what the orders grid answers", () => {
  const field = (page: Page, name: string) =>
    bar(page).locator(`[data-field="${name}"]`);

  test("each filter is available on the whole table, a negation included", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    for (const name of ["total", "created_at", "customer_name", "region"]) {
      await expect(field(page, name)).not.toHaveAttribute(
        "data-unavailable",
        "",
      );
    }
    await bar(page).locator('[data-filter="customer_name.op"]').click();
    await expect(option(page, "not_contains")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(
      option(page, "not_contains").locator("[data-option-reason]"),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    await chooseOp(page, "total", "greater_or_equal");
    const value = bar(page).locator('[data-filter="total.value"]');
    await value.fill("200");
    await value.press("Enter");
    await expect(page).toHaveURL(/f\.total\.greater_or_equal=20000/);
    await pick(page, "status_code", "failed");
    await expectCount(
      page,
      await apiCount(
        page,
        "f.total.greater_or_equal=20000&f.status_code.any_of=failed",
      ),
      "exact",
    );
    await expect(page.locator("[data-chip]")).toHaveCount(3);
  });

  test("match any runs on the orders grid, and the server answers it", async ({
    page,
  }) => {
    const pair = "f.status_code.any_of=failed&f.channel.any_of=phone";
    await openGrid(page, `/orders?${pair}`);
    await expect(
      bar(page).locator('[data-filter="combine"]'),
    ).not.toHaveAttribute("aria-description", /.+/);
    const both = await apiCount(page, pair);
    await expectCount(page, both, "exact");
    await bar(page).locator('[data-combine="or"]').click();
    await expect(page).toHaveURL(/match=any/);
    const either = await apiCount(page, `${pair}&match=any`);
    expect(either).toBeGreaterThan(both);
    await expectCount(page, either, "exact");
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

  test("a filter the route's index check refuses shows its message after the request", async ({
    page,
  }) => {
    const refused = await page.request.get("/api/orders?f.note.contains=gift");
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: "filter_not_indexed",
      params: { field: "note" },
    });
    const negated = await page.request.get(
      "/api/orders?f.customer_name.not_contains=gift&limit=5",
    );
    expect(negated.status()).toBe(200);
    await openGrid(page, "/orders");
    const answer = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/orders" &&
        response.status() === 400,
    );
    const input = bar(page).locator('[data-filter="note.value"]');
    await input.fill("gift");
    await input.press("Enter");
    await answer;
    await expect(page.locator("[data-feed-state=error]")).toHaveText(
      "This grid cannot filter by Note: no index covers it.",
    );
    await expect(page).toHaveURL(/f\.note\.contains=gift/);
    await expect(
      page.locator('[data-chip="filter:note:contains"]'),
    ).toBeVisible();
  });

  test("the sidebar shows Match any, the search and each filter with no reason under them", async ({
    page,
  }) => {
    await openGrid(page, "/orders");
    await page.locator("[data-part=filter-sidebar-trigger]").click();
    const sidebar = page.locator("[data-part=filter-sidebar]");
    await expect(sidebar.locator('[data-field="combine"]')).toBeVisible();
    await expect(sidebar.locator('[data-field="search"]')).toBeVisible();
    await expect(sidebar.locator("[data-unavailable]")).toHaveCount(0);
    for (const name of [
      "combine",
      "search",
      "customer_name",
      "total",
      "note",
    ]) {
      await expect(
        sidebar.locator(`[data-field="${name}"] [data-field-reason]`),
      ).toHaveCount(0);
    }
  });

  test("the in-memory grid takes contains and match any", async ({ page }) => {
    await openGrid(page, "/memory");
    await expect(field(page, "title")).not.toHaveAttribute(
      "data-unavailable",
      "",
    );
    const input = bar(page).locator('[data-filter="title.value"]');
    await input.fill("fix");
    await input.press("Enter");
    await expect(page).toHaveURL(/f\.title\.contains=fix/);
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
    await bar(page).locator('[data-combine="or"]').click();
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
  test("the operator select and the chips render under dir=rtl", async ({
    page,
  }) => {
    await openGrid(
      page,
      "/rtl?f.status_code.none_of=cancelled&f.created_at.in_period=last-7-days",
    );
    await expect(chip(page, "filter:status_code:none_of")).toContainText(
      "Status none of:",
    );
    await expect(chip(page, "filter:created_at:in_period")).toHaveText(
      "Created in period Last 7 days",
    );
    const opSelect = bar(page).locator('[data-filter="status_code.op"]');
    await expect(opSelect).toContainText("none of");
    const [opBox, valueBox] = await Promise.all([
      opSelect.boundingBox(),
      bar(page).locator('[data-filter="status_code"]').boundingBox(),
    ]);
    expect(opBox!.x).toBeGreaterThan(valueBox!.x);
    await openGrid(page, "/rtl?f.assignee.blank=");
    await expect(chip(page, "filter:assignee:blank")).toHaveText(
      "Assignee blank",
    );
  });
});
