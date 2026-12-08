import { describe, expect, test } from "bun:test";
import { partAttrs } from "@ui-sdk/core/testing";

import { board } from "./board-primitive.ts";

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
