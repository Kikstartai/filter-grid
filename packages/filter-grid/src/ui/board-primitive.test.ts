import { describe, expect, test } from "bun:test";
import { partAttrs } from "@ui-sdk/core/testing";

import { board, resolveDropIndex } from "./board-primitive.ts";

const LANES: Record<string, string[]> = {
  completed: ["c1"],
  shipped: ["s1"],
  paid: ["p1"],
  pending: ["n1"],
  refunded: [],
};

const ALLOWED: [string, string][] = [
  ["paid", "shipped"],
  ["paid", "refunded"],
  ["pending", "paid"],
];

function createBoard() {
  const instance = board({
    id: "board",
    source: {
      statusOf: (id) =>
        Object.keys(LANES).find((lane) => LANES[lane].includes(id)) ?? null,
      idsOf: (lane) => LANES[lane] ?? [],
      allows: (from, to) => ALLOWED.some(([a, b]) => a === from && b === to),
      loadMore: () => undefined,
    },
  });
  for (const [lane, ids] of Object.entries(LANES)) {
    instance.api.setList(lane, ids);
  }
  return instance;
}

function listClosed(instance: ReturnType<typeof createBoard>): string[] {
  return Object.keys(LANES).filter(
    (lane) =>
      partAttrs(instance.part("column", { value: lane }))["data-closed"] === "",
  );
}

describe("closed lanes while a card moves", () => {
  test("no lane is closed while nothing moves", () => {
    expect(listClosed(createBoard())).toEqual([]);
  });

  test("a moving card closes exactly the lanes it may not move to, never its own", () => {
    const instance = createBoard();
    instance.api.transfer.grab("p1");
    expect(listClosed(instance)).toEqual(["completed", "pending"]);
  });

  test("the lanes open again when the move is cancelled or dropped", () => {
    const instance = createBoard();
    instance.api.transfer.grab("p1");
    instance.api.transfer.cancel();
    expect(listClosed(instance)).toEqual([]);
    instance.api.transfer.grab("n1");
    expect(listClosed(instance)).toEqual(["completed", "shipped", "refunded"]);
    instance.api.transfer.drop();
    expect(listClosed(instance)).toEqual([]);
  });
});

const MIXED = [
  { index: 0, start: 0, size: 60 },
  { index: 1, start: 60, size: 200 },
  { index: 2, start: 260, size: 40 },
  { index: 3, start: 300, size: 120 },
];

describe("the board's drop index", () => {
  test("is the first card whose middle lies at or below the pointer, over mixed heights", () => {
    expect(resolveDropIndex(MIXED, 0, 4, null, 0, 0)).toBe(0);
    expect(resolveDropIndex(MIXED, 29, 4, null, 0, 0)).toBe(0);
    expect(resolveDropIndex(MIXED, 31, 4, null, 0, 0)).toBe(1);
    expect(resolveDropIndex(MIXED, 159, 4, null, 0, 0)).toBe(1);
    expect(resolveDropIndex(MIXED, 161, 4, null, 0, 0)).toBe(2);
    expect(resolveDropIndex(MIXED, 281, 4, null, 0, 0)).toBe(3);
  });

  test("is the last card below every middle", () => {
    expect(resolveDropIndex(MIXED, 359, 4, null, 0, 0)).toBe(3);
    expect(resolveDropIndex(MIXED, 5000, 4, null, 0, 0)).toBe(3);
  });

  test("follows the shown window when the first cards are scrolled away", () => {
    const shown = MIXED.map((item) => ({ ...item, index: item.index + 10 }));
    expect(resolveDropIndex(shown, 161, 20, null, 0, 0)).toBe(12);
  });

  test("measures the middle below a lead gap at the top of each card's slot", () => {
    expect(resolveDropIndex(MIXED, 33, 4, null, 8, 0)).toBe(0);
    expect(resolveDropIndex(MIXED, 35, 4, null, 8, 0)).toBe(1);
    expect(resolveDropIndex(MIXED, 164, 4, null, 8, 0)).toBe(1);
    expect(resolveDropIndex(MIXED, 165, 4, null, 8, 0)).toBe(2);
  });

  test("puts the moving card where its middle lands nearest the pointer, with the others read as if it were lifted out", () => {
    // The 200px card at index 1 is moving: the cards below it close up by 200px.
    expect(resolveDropIndex(MIXED, 130, 4, 1, 0, 200)).toBe(0);
    expect(resolveDropIndex(MIXED, 131, 4, 1, 0, 200)).toBe(1);
    expect(resolveDropIndex(MIXED, 180, 4, 1, 0, 200)).toBe(1);
    expect(resolveDropIndex(MIXED, 181, 4, 1, 0, 200)).toBe(2);
    expect(resolveDropIndex(MIXED, 400, 4, 1, 0, 200)).toBe(3);
  });

  test("a held card's own middle keeps it in its slot, over mixed heights", () => {
    for (const item of MIXED) {
      const middle = item.start + (item.size + 8) / 2;
      expect(resolveDropIndex(MIXED, middle, 4, item.index, 8, item.size)).toBe(
        item.index,
      );
    }
  });

  test("takes the moving card's height as given over its estimate in a lane it has just entered", () => {
    const entered = [
      { index: 0, start: 0, size: 100 },
      { index: 1, start: 100, size: 98 },
      { index: 2, start: 198, size: 100 },
    ];
    expect(resolveDropIndex(entered, 150, 3, 1, 8, 300)).toBe(0);
    expect(resolveDropIndex(entered, 150, 3, 1, 8, 98)).toBe(1);
  });

  test("gives the same answer wherever an entering card sits, while its slot still holds the estimate", () => {
    const sizes = [100, 60, 140];
    for (const offset of [20, 90, 150, 230, 320]) {
      const answers = [0, 1, 2, 3].map((at) => {
        const slots = [...sizes];
        slots.splice(at, 0, 98);
        let start = 0;
        const items = slots.map((slot, index) => {
          const item = { index, start, size: slot };
          start += slot;
          return item;
        });
        return resolveDropIndex(items, offset, 4, at, 8, 300);
      });
      expect(new Set(answers).size).toBe(1);
    }
  });

  test("reads a moving card scrolled out above the window as lifted out by its own height", () => {
    const below = MIXED.map((item) => ({
      ...item,
      index: item.index + 6,
      start: item.start + 500,
    }));
    const moving = { index: 5, start: 400, size: 100 };
    for (const offset of [420, 530, 600, 700, 900]) {
      expect(resolveDropIndex(below, offset, 20, 5, 8, 100)).toBe(
        resolveDropIndex([moving, ...below], offset, 20, 5, 8, 100),
      );
    }
  });

  test("a card dropped on an equal neighbour's middle takes its place, down or up, by half a card", () => {
    const EQUAL = [0, 1, 2, 3].map((index) => ({
      index,
      start: index * 100,
      size: 100,
    }));
    for (const nudge of [-49, 0, 49]) {
      expect(resolveDropIndex(EQUAL, 154 + nudge, 4, 0, 8, 100)).toBe(1);
      expect(resolveDropIndex(EQUAL, 154 + nudge, 4, 2, 8, 100)).toBe(1);
    }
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
        return resolveDropIndex(items, offset, 4, at, 0, 40);
      });
      expect(new Set(answers).size).toBe(1);
    }
  });

  test("past the last shown card it takes the place after it, not the lane's end", () => {
    const shown = MIXED.map((item) => ({ ...item, index: item.index + 10 }));
    expect(resolveDropIndex(shown, 5000, 40, null, 0, 0)).toBe(14);
    expect(resolveDropIndex(shown, 5000, 40, 12, 0, 40)).toBe(13);
  });

  test("stays inside the lane", () => {
    expect(resolveDropIndex([], 100, 0, null, 0, 0)).toBe(0);
    expect(resolveDropIndex(MIXED, 5000, 2, null, 0, 0)).toBe(1);
  });
});
