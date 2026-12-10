import { describe, expect, test } from "bun:test";

import {
  createRowPanelStore,
  resolveRowPanelWidth,
  ROW_PANEL_WIDE_WIDTH,
  ROW_PANEL_WIDTH,
  normalizeRowPanelSize,
} from "./row-panel-state.ts";

describe("the row panel's size", () => {
  test("is the normal width until expanded, then the wide one", () => {
    const store = createRowPanelStore();
    expect(resolveRowPanelWidth(store.get())).toBe(ROW_PANEL_WIDTH);
    store.setExpanded(true);
    expect(resolveRowPanelWidth(store.get())).toBe(ROW_PANEL_WIDE_WIDTH);
    store.setExpanded(false);
    expect(resolveRowPanelWidth(store.get())).toBe(ROW_PANEL_WIDTH);
  });

  test("a dragged width wins and leaves the panel not expanded", () => {
    const store = createRowPanelStore();
    store.setExpanded(true);
    store.setWidth(512.4);
    expect(store.get()).toMatchObject({ width: 512, expanded: false });
    expect(resolveRowPanelWidth(store.get())).toBe(512);
  });

  test("starts at the size it is given", () => {
    const store = createRowPanelStore({ width: null, expanded: true });
    expect(store.get().expanded).toBe(true);
  });

  test("a stored value of the wrong shape is ignored", () => {
    expect(normalizeRowPanelSize({ width: "wide" })).toBeNull();
    expect(normalizeRowPanelSize({ width: 600, expanded: false })).toEqual({
      width: 600,
      expanded: false,
    });
  });
});

describe("a mounted row panel", () => {
  test("is counted while attached", () => {
    const store = createRowPanelStore();
    const detach = store.attach();
    expect(store.get().mounted).toBe(1);
    detach();
    expect(store.get().mounted).toBe(0);
  });
});
