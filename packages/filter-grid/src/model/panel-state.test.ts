import { describe, expect, test } from "bun:test";

import { createPanelStore, type PanelPersistence } from "./panel-state.ts";

function memory(initial: unknown): PanelPersistence & { saved: boolean[] } {
  const saved: boolean[] = [];
  return { saved, load: () => initial, save: (open) => void saved.push(open) };
}

describe("a panel's open state", () => {
  test("is unknown until restored, then holds the stored value", async () => {
    const store = createPanelStore(memory(false));
    expect(store.getOpen()).toBeNull();
    await store.restore();
    expect(store.getOpen()).toBe(false);
  });

  test("a stored value that is no yes or no is ignored", async () => {
    const store = createPanelStore(memory("open"));
    await store.restore();
    expect(store.getOpen()).toBeNull();
  });

  test("a change is saved, and a late restore does not undo it", async () => {
    const persistence = memory(true);
    const store = createPanelStore(persistence);
    store.setOpen(false);
    await store.restore();
    expect(store.getOpen()).toBe(false);
    expect(persistence.saved).toEqual([false]);
  });
});
