import { describe, expect, test } from "bun:test";

import {
  createCardVirtualizer,
  fitCardColumns,
  resolveCardColumns,
} from "./card-virtualizer.ts";

describe("the card list", () => {
  test("fits more cards per line as it widens, up to its most columns", () => {
    const widths = [0, 639, 640, 1023, 1024, 1439, 1440, 2400];
    expect(widths.map(fitCardColumns)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(resolveCardColumns(4, 2)).toBe(2);
    expect(resolveCardColumns(4, 0)).toBe(1);
    expect(resolveCardColumns(4, Number.NaN)).toBe(4);
  });

  test("virtualizes lines of cards, each keyed by its column count and first card", () => {
    const rows = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
    const virtual = createCardVirtualizer(() => ({
      rows,
      columns: 2,
      onEndReached: () => undefined,
    }));
    virtual.refresh();
    expect(virtual.size()).toBeGreaterThan(0);
    expect(virtual.items().map((item) => item.key)).toEqual([
      "2:a",
      "2:c",
      "2:e",
    ]);
  });
});
