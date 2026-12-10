import { describe, expect, test } from "bun:test";

import { createPanelStore, normalizeSidebarOpen } from "./panel-state.ts";

describe("a panel's open state", () => {
  test("is unknown until set, then holds the value", () => {
    const store = createPanelStore();
    expect(store.getOpen()).toBeNull();
    store.setOpen(false);
    expect(store.getOpen()).toBe(false);
    expect(createPanelStore(true).getOpen()).toBe(true);
  });

  test("a stored value that is no yes or no is ignored", () => {
    expect(normalizeSidebarOpen("open")).toBeNull();
    expect(normalizeSidebarOpen(false)).toBe(false);
  });
});
