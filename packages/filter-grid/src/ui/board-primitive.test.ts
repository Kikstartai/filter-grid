import { describe, expect, test } from "bun:test";

import { resolveDropIndex } from "./board-primitive.ts";

const MIXED = [
  { index: 0, start: 0, size: 60 },
  { index: 1, start: 60, size: 200 },
  { index: 2, start: 260, size: 40 },
  { index: 3, start: 300, size: 120 },
];

describe("the board's drop index", () => {
  test("is the first card whose middle lies at or below the pointer, over mixed heights", () => {
    expect(resolveDropIndex(MIXED, 0, 4)).toBe(0);
    expect(resolveDropIndex(MIXED, 29, 4)).toBe(0);
    expect(resolveDropIndex(MIXED, 31, 4)).toBe(1);
    expect(resolveDropIndex(MIXED, 159, 4)).toBe(1);
    expect(resolveDropIndex(MIXED, 161, 4)).toBe(2);
    expect(resolveDropIndex(MIXED, 281, 4)).toBe(3);
  });

  test("is the last card below every middle", () => {
    expect(resolveDropIndex(MIXED, 359, 4)).toBe(3);
    expect(resolveDropIndex(MIXED, 5000, 4)).toBe(3);
  });

  test("follows the shown window when the first cards are scrolled away", () => {
    const shown = MIXED.map((item) => ({ ...item, index: item.index + 10 }));
    expect(resolveDropIndex(shown, 161, 20)).toBe(12);
  });

  test("measures the middle below a lead gap at the top of each card's slot", () => {
    expect(resolveDropIndex(MIXED, 33, 4, 8)).toBe(0);
    expect(resolveDropIndex(MIXED, 35, 4, 8)).toBe(1);
    expect(resolveDropIndex(MIXED, 164, 4, 8)).toBe(1);
    expect(resolveDropIndex(MIXED, 165, 4, 8)).toBe(2);
  });

  test("stays inside the lane", () => {
    expect(resolveDropIndex([], 100, 0)).toBe(0);
    expect(resolveDropIndex(MIXED, 5000, 2)).toBe(1);
  });
});
