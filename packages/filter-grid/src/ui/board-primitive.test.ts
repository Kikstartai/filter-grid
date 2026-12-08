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
    expect(resolveDropIndex(MIXED, 33, 4, null, 8)).toBe(0);
    expect(resolveDropIndex(MIXED, 35, 4, null, 8)).toBe(1);
    expect(resolveDropIndex(MIXED, 164, 4, null, 8)).toBe(1);
    expect(resolveDropIndex(MIXED, 165, 4, null, 8)).toBe(2);
  });

  test("reads the other cards as if the moving one were lifted out, so a drop over a card's middle settles there", () => {
    // The 200px card at index 1 is moving: the cards below it close up by 200px.
    expect(resolveDropIndex(MIXED, 29, 4, 1)).toBe(0);
    expect(resolveDropIndex(MIXED, 31, 4, 1)).toBe(1);
    expect(resolveDropIndex(MIXED, 80, 4, 1)).toBe(1);
    expect(resolveDropIndex(MIXED, 81, 4, 1)).toBe(2);
    expect(resolveDropIndex(MIXED, 400, 4, 1)).toBe(3);
  });

  test("gives the same answer wherever the moving card sits now", () => {
    const placed = (moving: number, at: number) => {
      const sizes = [60, 200, 40, 120];
      const order = sizes.map((_, index) => index).filter((i) => i !== moving);
      order.splice(at, 0, moving);
      let start = 0;
      return {
        items: order.map((card, index) => {
          const item = { index, start, size: sizes[card] };
          start += sizes[card];
          return item;
        }),
        at,
      };
    };
    for (const offset of [10, 50, 90, 130, 200]) {
      const answers = [0, 1, 2, 3].map((at) => {
        const { items } = placed(2, at);
        return resolveDropIndex(items, offset, 4, at);
      });
      expect(new Set(answers).size).toBe(1);
    }
  });

  test("past the last shown card it takes the place after it, not the lane's end", () => {
    const shown = MIXED.map((item) => ({ ...item, index: item.index + 10 }));
    expect(resolveDropIndex(shown, 5000, 40)).toBe(14);
    expect(resolveDropIndex(shown, 5000, 40, 12)).toBe(13);
  });

  test("lifts an estimated height when the moving card is not shown", () => {
    const shown = MIXED.map((item) => ({ ...item, index: item.index + 10 }));
    // The moving card at index 2 sits above the window, so every shown card closes up by the estimate.
    expect(resolveDropIndex(shown, -80, 40, 2, 0, 100)).toBe(9);
    expect(resolveDropIndex(shown, 0, 40, 2, 0, 100)).toBe(10);
  });

  test("stays inside the lane", () => {
    expect(resolveDropIndex([], 100, 0)).toBe(0);
    expect(resolveDropIndex(MIXED, 5000, 2)).toBe(1);
  });
});
