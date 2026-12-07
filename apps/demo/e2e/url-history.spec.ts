import type { Page } from "@playwright/test";

import { expect, openGrid, pick, pills, test } from "./fixtures";

function params(page: Page): string[] {
  const url = new URL(page.url());
  return [
    url.pathname,
    ...[...url.searchParams].map(([k, v]) => `${k}=${v}`).sort(),
  ];
}

const team = (page: Page) =>
  pills(page).locator('[data-pill-field="team"][data-active]');
const priority = (page: Page) =>
  pills(page).locator('[data-pill-field="priority"][data-active]');

test("Back lands on an entry the grid wrote, and Forward returns to the next one", async ({
  page,
}) => {
  await openGrid(page, "/memory");
  await pick(page, "team", "growth");
  await pick(page, "priority", "high");
  expect(params(page)).toEqual([
    "/memory",
    "f.priority.in=high",
    "f.team.in=growth",
  ]);

  await page.goBack();
  await expect(priority(page)).toHaveCount(0);
  await expect(team(page)).toBeVisible();
  expect(params(page)).toEqual(["/memory", "f.team.in=growth"]);

  await page.goBack();
  await expect(team(page)).toHaveCount(0);
  expect(params(page)).toEqual(["/memory"]);

  await page.goForward();
  await expect(team(page)).toBeVisible();
  await expect(priority(page)).toHaveCount(0);
  expect(params(page)).toEqual(["/memory", "f.team.in=growth"]);
});

test("another script's pushState keeps the grid's filters and its own parameter", async ({
  page,
}) => {
  await openGrid(page, "/memory");
  await pick(page, "team", "growth");
  await expect(team(page)).toBeVisible();

  await page.evaluate(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("panel", "help");
    window.history.pushState(null, "", url);
  });
  await expect(team(page)).toBeVisible();
  expect(params(page)).toEqual(["/memory", "f.team.in=growth", "panel=help"]);

  await pick(page, "priority", "high");
  expect(params(page)).toEqual([
    "/memory",
    "f.priority.in=high",
    "f.team.in=growth",
    "panel=help",
  ]);
  await page.goBack();
  await expect(priority(page)).toHaveCount(0);
  await expect(team(page)).toBeVisible();
  expect(params(page)).toEqual(["/memory", "f.team.in=growth", "panel=help"]);
});
