import { describe, expect, test } from "bun:test";

import {
  createRowPanelStore,
  resolveRowPanelWidth,
  ROW_PANEL_WIDE_WIDTH,
  ROW_PANEL_WIDTH,
  type RowPanelPersistence,
  type RowPanelSize,
} from "./row-panel-state.ts";

function memory(
  initial: unknown,
): RowPanelPersistence & { saved: RowPanelSize[] } {
  const saved: RowPanelSize[] = [];
  return { saved, load: () => initial, save: (size) => void saved.push(size) };
}

describe("the row panel's size", () => {
  test("is the normal width until expanded, then the wide one", () => {
    const store = createRowPanelStore(memory(null));
    expect(resolveRowPanelWidth(store.get())).toBe(ROW_PANEL_WIDTH);
    store.setExpanded(true);
    expect(resolveRowPanelWidth(store.get())).toBe(ROW_PANEL_WIDE_WIDTH);
    store.setExpanded(false);
    expect(resolveRowPanelWidth(store.get())).toBe(ROW_PANEL_WIDTH);
  });

  test("a dragged width wins and leaves the panel not expanded", () => {
    const store = createRowPanelStore(memory(null));
    store.setExpanded(true);
    store.setWidth(512.4);
    expect(store.get()).toMatchObject({ width: 512, expanded: false });
    expect(resolveRowPanelWidth(store.get())).toBe(512);
  });

  test("is restored from what was saved, unless the user changed it first", async () => {
    const restored = createRowPanelStore(
      memory({ width: null, expanded: true }),
    );
    await restored.restore();
    expect(restored.get().expanded).toBe(true);
    const persistence = memory({ width: 600, expanded: false });
    const changed = createRowPanelStore(persistence);
    changed.setExpanded(true);
    await changed.restore();
    expect(changed.get()).toMatchObject({ width: null, expanded: true });
    expect(persistence.saved).toEqual([{ width: null, expanded: true }]);
  });

  test("a stored value of the wrong shape is ignored", async () => {
    const store = createRowPanelStore(memory({ width: "wide" }));
    await store.restore();
    expect(store.get()).toMatchObject({ width: null, expanded: false });
  });
});

describe("a mounted row panel", () => {
  test("is counted while attached", () => {
    const store = createRowPanelStore(memory(null));
    const detach = store.attach();
    expect(store.get().mounted).toBe(1);
    detach();
    expect(store.get().mounted).toBe(0);
  });
});
