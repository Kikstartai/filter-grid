import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const RUNS = 15;
const ROWS_PATH = /\/orders_grid$/;

const CASES = [
  { name: "First page", search: "" },
  {
    name: "A filter change (Status = Paid)",
    search: "?f.status_code.in=paid",
  },
  { name: "A sort change (Total, descending)", search: "?sort=total.desc" },
];

async function timeRowsRequest(page: Page, search: string): Promise<number> {
  const response = page.waitForResponse((candidate) => {
    const url = new URL(candidate.url());
    return (
      candidate.request().method() === "GET" &&
      ROWS_PATH.test(url.pathname) &&
      url.searchParams.has("limit") &&
      candidate.status() === 200
    );
  });
  await page.goto(`/orders${search}`);
  const done = await response;
  await done.finished();
  const timing = done.request().timing();
  return timing.responseEnd - timing.requestStart;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

test("times the /orders rows request", async ({ page }) => {
  test.setTimeout(240_000);
  const lines = [
    "| Request | Median | Min | Max |",
    "| ------- | ------ | --- | --- |",
  ];
  for (const { name, search } of CASES) {
    await timeRowsRequest(page, search);
    const times: number[] = [];
    for (let run = 0; run < RUNS; run += 1) {
      times.push(await timeRowsRequest(page, search));
    }
    expect(times.length).toBe(RUNS);
    lines.push(
      `| ${name} | ${median(times).toFixed(1)} ms | ${Math.min(...times).toFixed(1)} ms | ${Math.max(...times).toFixed(1)} ms |`,
    );
  }
  writeFileSync(
    join(process.env.TIMING_OUT ?? "lag", "orders-timing.md"),
    `${lines.join("\n")}\n`,
  );
});
