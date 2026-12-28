import type { Page } from "@playwright/test";

import { expect, open, test } from "./fixtures";

interface Case {
  path: string;
  viewTypes: string[];
}

const PAGES: Case[] = [
  {
    path: "/orders?f.channel.in=phone",
    viewTypes: ["table", "list", "cards", "board"],
  },
  {
    path: "/rtl?f.channel.in=phone",
    viewTypes: ["table", "list", "cards", "board"],
  },
  { path: "/restyled", viewTypes: ["table"] },
  { path: "/memory", viewTypes: ["table", "list", "cards", "board"] },
  { path: "/localized/en", viewTypes: ["table", "list", "cards", "board"] },
  { path: "/editing", viewTypes: ["table", "list", "cards"] },
  { path: "/features", viewTypes: ["table"] },
  { path: "/components", viewTypes: ["table", "list", "cards"] },
];

const WIDTHS = [1500, 800, 375];

function withViewType(path: string, viewType: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}view-type=${viewType}`;
}

const firstCheck = (page: Page) => page.locator("[data-select-row]").first();

const boxOf = async (page: Page) => {
  const box = await firstCheck(page).boundingBox();
  return box && { x: Math.round(box.x), y: Math.round(box.y) };
};

// Whether anything in the stacked top row is cut off, or lies over the rows below it.
function readTopRow() {
  const cell = document
    .querySelector("[data-select-row]")
    ?.closest(".fg-grid, .fg-list, .fg-cards, .fg-board")
    ?.querySelector<HTMLElement>(".fg-selection-cell");
  if (!cell) {
    return "no selection cell";
  }
  const box = cell.getBoundingClientRect();
  const problems: string[] = [];
  const shown = [...cell.querySelectorAll<HTMLElement>("*")].filter(
    (element) =>
      getComputedStyle(element).visibility === "visible" &&
      element.getBoundingClientRect().width > 0,
  );
  for (const element of shown) {
    const rect = element.getBoundingClientRect();
    const name = String(element.className || element.tagName);
    if (rect.left < box.left - 1 || rect.right > box.right + 1) {
      problems.push(`outside: ${name}`);
    }
    if (rect.bottom > box.bottom + 1 || rect.top < box.top - 1) {
      problems.push(`below: ${name}`);
    }
    const clipped =
      element.clientWidth > 0 &&
      element.scrollWidth > element.clientWidth + 1 &&
      getComputedStyle(element).textOverflow !== "ellipsis";
    if (clipped) {
      problems.push(`clipped: ${name}`);
    }
  }
  const line = cell.closest(".fg-list-top, .fg-cards-top") ?? cell;
  const next = line.nextElementSibling?.getBoundingClientRect();
  if (next && next.height > 0 && next.top < box.bottom - 1) {
    problems.push("the rows overlap the top row");
  }
  return problems.join(", ");
}

async function selectAndClear(page: Page, url: string) {
  await open(page, url);
  await expect(firstCheck(page)).toBeVisible();
  const grid = page
    .locator(".fg-grid, .fg-list, .fg-cards, .fg-board")
    .filter({ has: firstCheck(page) });
  const cell = grid.locator(".fg-selection-cell");
  const line = cell.locator(":scope > :not(.fg-selection)");
  const bar = cell.locator(":scope > .fg-selection");
  const lineShown = () =>
    line.evaluate((element) => getComputedStyle(element).visibility);
  const before = await boxOf(page);
  expect(await page.evaluate(readTopRow)).toBe("");
  await expect.poll(lineShown).toBe("visible");
  await expect(bar).toBeHidden();

  await firstCheck(page).click();
  await expect(bar.getByRole("status")).toHaveText("1 selected");
  await expect.poll(lineShown).toBe("hidden");
  expect(await boxOf(page)).toEqual(before);
  expect(await page.evaluate(readTopRow)).toBe("");

  await bar.getByRole("button", { name: "Clear selection" }).click();
  await expect(bar).toBeHidden();
  await expect.poll(lineShown).toBe("visible");
  expect(await boxOf(page)).toEqual(before);
}

for (const { path, viewTypes } of PAGES) {
  for (const viewType of viewTypes) {
    test(`journey 1 on ${path} in the ${viewType}: selecting and clearing a row moves nothing`, async ({
      page,
    }) => {
      await selectAndClear(page, withViewType(path, viewType));
    });
  }
}

for (const width of WIDTHS) {
  for (const viewType of ["table", "list", "cards", "board"]) {
    test(`journey 1 at ${width}px in the ${viewType}: the top row is never clipped, with or without a selection`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await selectAndClear(
        page,
        withViewType("/orders?f.channel.in=phone", viewType),
      );
    });
  }
}
