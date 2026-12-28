import { describe, expect, test } from "bun:test";

import {
  canSelectMatching,
  createSelectionStore,
  mayOfferMatching,
  readSelectAll,
} from "./selection.ts";

describe("the selection", () => {
  test("holds the rows a layout reports", () => {
    const selection = createSelectionStore();
    selection.change(["a", "d"], 10);
    expect(selection.get()).toEqual({
      ids: ["a", "d"],
      allMatching: false,
      key: 0,
    });
  });

  test("every matching row stays selected only while each loaded row does", () => {
    const selection = createSelectionStore();
    selection.selectMatching(["a", "b"]);
    expect(selection.get().allMatching).toBe(true);
    selection.change(["a", "b", "c"], 3);
    expect(selection.get().allMatching).toBe(true);
    selection.change(["a", "b"], 3);
    expect(selection.get().allMatching).toBe(false);
    selection.change(["a", "b", "c"], 3);
    expect(selection.get().allMatching).toBe(false);
  });

  test("an empty selection, as a new query leaves, ends every-matching", () => {
    const selection = createSelectionStore();
    selection.selectMatching(["a"]);
    selection.change([], 0);
    expect(selection.get()).toEqual({ ids: [], allMatching: false, key: 0 });
  });

  test("clear asks the layout to clear its own and release does not", () => {
    const selection = createSelectionStore();
    selection.change(["a"], 1);
    selection.clear();
    expect(selection.get()).toEqual({ ids: [], allMatching: false, key: 1 });
    selection.change(["b"], 1);
    selection.release();
    expect(selection.get()).toEqual({ ids: [], allMatching: false, key: 1 });
  });

  test("select all matching is offered over a full page with more to come, never over groups", () => {
    const offer = { grouped: false, hasNext: true, selected: 5, loaded: 5 };
    expect(canSelectMatching(offer)).toBe(true);
    expect(canSelectMatching({ ...offer, selected: 4 })).toBe(false);
    expect(canSelectMatching({ ...offer, hasNext: false })).toBe(false);
    expect(canSelectMatching({ ...offer, grouped: true })).toBe(false);
    expect(canSelectMatching({ ...offer, selected: 0, loaded: 0 })).toBe(false);
  });

  test("the select all box is off, partly on or on by how many loaded rows are ticked", () => {
    const none = { selected: 0, loaded: 3, allMatching: false };
    expect(readSelectAll(none)).toBe(false);
    expect(readSelectAll({ ...none, selected: 1 })).toBe("indeterminate");
    expect(readSelectAll({ ...none, selected: 3 })).toBe(true);
    expect(readSelectAll({ ...none, loaded: 0 })).toBe(false);
  });

  test("the select all box stays on while everything matching is selected and a page has just loaded", () => {
    const next = { selected: 3, loaded: 6, allMatching: true };
    expect(readSelectAll(next)).toBe(true);
    expect(readSelectAll({ ...next, allMatching: false })).toBe(
      "indeterminate",
    );
  });

  test("the offer keeps its place from the first page to the last, never over one full page or groups", () => {
    const first = { grouped: false, hasNext: true, pages: 1 };
    expect(mayOfferMatching(first)).toBe(true);
    expect(mayOfferMatching({ ...first, hasNext: false, pages: 2 })).toBe(true);
    expect(mayOfferMatching({ ...first, hasNext: false })).toBe(false);
    expect(mayOfferMatching({ ...first, grouped: true })).toBe(false);
  });
});
