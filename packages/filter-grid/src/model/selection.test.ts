import { describe, expect, test } from "bun:test";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { createGridStores } from "./grid-stores.ts";
import { NO_STORAGE } from "./grid-storage.ts";
import { createMemorySource } from "./memory-source.ts";
import {
  canSelectMatching,
  countLoaded,
  createSelectionStore,
  mayOfferMatching,
  readSelectAll,
} from "./selection.ts";

const LOADED = ["a", "b", "c", "d"];

describe("the selection", () => {
  test("a press ticks a row, and a second one unticks it", () => {
    const selection = createSelectionStore();
    selection.press("a", LOADED, false);
    selection.press("d", LOADED, false);
    expect(selection.get()).toEqual({ ids: ["a", "d"], allMatching: false });
    expect(selection.isSelected("a")).toBe(true);
    selection.press("a", LOADED, false);
    expect(selection.get().ids).toEqual(["d"]);
    expect(selection.isSelected("a")).toBe(false);
  });

  test("a range runs from the last row pressed, either way, keeping what was selected", () => {
    const selection = createSelectionStore();
    selection.press("d", LOADED, false);
    selection.press("b", LOADED, false);
    selection.press("c", LOADED, true);
    expect(selection.get().ids).toEqual(["d", "b", "c"]);
    selection.press("a", LOADED, true);
    expect(selection.get().ids).toEqual(["d", "b", "a"]);
  });

  test("a range whose first row this view has not loaded starts at the row pressed", () => {
    const selection = createSelectionStore();
    selection.press("elsewhere", LOADED, false);
    selection.press("c", LOADED, true);
    expect(selection.get().ids).toEqual(["elsewhere", "c"]);
    selection.press("d", LOADED, true);
    expect(selection.get().ids).toEqual(["elsewhere", "c", "d"]);
  });

  test("select all ticks every loaded row, then none of them, and leaves another view's rows", () => {
    const selection = createSelectionStore();
    selection.press("elsewhere", LOADED, false);
    selection.press("b", LOADED, false);
    selection.toggleAll(LOADED);
    expect([...selection.get().ids].sort()).toEqual([...LOADED, "elsewhere"]);
    selection.toggleAll(LOADED);
    expect(selection.get().ids).toEqual(["elsewhere"]);
  });

  test("everything matching covers every row until one is unticked, which leaves the other loaded rows", () => {
    const selection = createSelectionStore();
    selection.selectMatching();
    expect(selection.isSelected("never loaded")).toBe(true);
    selection.press("c", LOADED, true);
    expect(selection.get().allMatching).toBe(true);
    selection.press("c", LOADED, false);
    expect(selection.get()).toEqual({
      ids: ["a", "b", "d"],
      allMatching: false,
    });
  });

  test("select all pressed over everything matching clears it", () => {
    const selection = createSelectionStore();
    selection.selectMatching();
    selection.toggleAll(LOADED);
    expect(selection.get()).toEqual({ ids: [], allMatching: false });
  });

  test("only the rows a view has loaded count towards its select all box", () => {
    const some = { ids: ["a", "elsewhere"], allMatching: false };
    expect(countLoaded(some, LOADED)).toBe(1);
    expect(countLoaded({ ids: [], allMatching: true }, LOADED)).toBe(4);
  });

  test("a new query clears it and a view type switch does not", () => {
    const { state } = createGridStores(
      TEST_DEF,
      createMemorySource(TEST_DEF, []),
      { timeZone: "UTC", storage: NO_STORAGE, holdsAllRows: true },
    );
    const { query, selection } = state;
    selection.press("a", LOADED, false);
    query.setViewType("cards");
    query.setOpenRow("a");
    expect(selection.get().ids).toEqual(["a"]);
    query.dispatch({ type: "setSearch", value: "acme" });
    expect(selection.get().ids).toEqual([]);
    selection.selectMatching();
    query.setViewType("list");
    expect(selection.get().allMatching).toBe(true);
    query.dispatch({ type: "setSort", field: "total", direction: "asc" });
    expect(selection.get().allMatching).toBe(false);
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
    const none = { selected: 0, loaded: 3 };
    expect(readSelectAll(none)).toBe(false);
    expect(readSelectAll({ ...none, selected: 1 })).toBe("indeterminate");
    expect(readSelectAll({ ...none, selected: 3 })).toBe(true);
    expect(readSelectAll({ ...none, loaded: 0 })).toBe(false);
  });

  test("the offer keeps its place from the first page to the last, never over one full page or groups", () => {
    const first = { grouped: false, hasNext: true, pages: 1 };
    expect(mayOfferMatching(first)).toBe(true);
    expect(mayOfferMatching({ ...first, hasNext: false, pages: 2 })).toBe(true);
    expect(mayOfferMatching({ ...first, hasNext: false })).toBe(false);
    expect(mayOfferMatching({ ...first, grouped: true })).toBe(false);
  });
});
