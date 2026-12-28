import { describe, expect, test } from "bun:test";

import { readSelectAll } from "../model/selection.ts";
import { rowPicker } from "./row-picker.ts";

function createPicker(order: string[]) {
  const reported: string[][] = [];
  const picker = rowPicker({
    id: "picker",
    order,
    onSelectedChange: (ids) => reported.push(ids),
  });
  const box = (loaded = order.length) =>
    readSelectAll({
      selected: picker.get().selected.length,
      loaded,
      allMatching: false,
    });
  return { picker, reported, box };
}

const press = (type = "click") => new Event(type) as MouseEvent;

describe("the row picker's select all", () => {
  test("ticks every loaded row, and clears once every one is ticked", () => {
    const { picker, reported, box } = createPicker(["a", "b", "c"]);
    expect(box()).toBe(false);
    picker.api.toggleAll();
    expect(box()).toBe(true);
    picker.api.toggleAll();
    expect(box()).toBe(false);
    expect(reported).toEqual([["a", "b", "c"], []]);
  });

  test("is partly on after one row is unticked, and then ticks the rest", () => {
    const { picker, box } = createPicker(["a", "b", "c"]);
    picker.api.toggleAll();
    picker.api.press("b", press());
    expect(box()).toBe("indeterminate");
    picker.api.toggleAll();
    expect(box()).toBe(true);
    expect([...picker.get().selected].sort()).toEqual(["a", "b", "c"]);
  });

  test("leaves a page loaded later unticked", () => {
    const { picker, box } = createPicker(["a", "b"]);
    picker.api.toggleAll();
    picker.setOptions({ id: "picker", order: ["a", "b", "c", "d"] });
    expect(picker.get().selected).toEqual(["a", "b"]);
    expect(box(4)).toBe("indeterminate");
    picker.api.toggleAll();
    expect(picker.get().selected).toEqual(["a", "b", "c", "d"]);
  });
});
