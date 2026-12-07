import { describe, expect, test } from "bun:test";

import { CONFORMANCE_DEF, CONFORMANCE_ROWS } from "./conformance.ts";
import { settle } from "./grid-def.fixture.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { createOpenRowStore } from "./open-row.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore } from "./row-store.ts";
import { createRowPanelStore } from "./row-panel-state.ts";
import { SourceError } from "./problems.ts";

function createMountedPanel() {
  const panel = createRowPanelStore({
    load: () => null,
    save: () => undefined,
  });
  panel.attach();
  return panel;
}

function createHarness(features = true, fail = false) {
  const memory = createMemoryDataSource(CONFORMANCE_DEF, CONFORMANCE_ROWS);
  const asked: string[] = [];
  const source = {
    ...memory,
    features: { ...memory.features, row: features },
    fetchRow: (key: string, signal: AbortSignal) => {
      asked.push(key);
      if (fail) {
        return Promise.reject(new SourceError("query_timeout", {}));
      }
      return memory.fetchRow(key, signal);
    },
  };
  const query = createQueryStore(
    CONFORMANCE_DEF,
    source.capabilities,
    defaultQuery(CONFORMANCE_DEF),
  );
  const rows = createRowStore(query, source, 3);
  const panel = createRowPanelStore({
    load: () => null,
    save: () => undefined,
  });
  const unmount = panel.attach();
  const open = createOpenRowStore(query, rows, source, panel);
  rows.subscribe(() => undefined);
  open.subscribe(() => undefined);
  return { query, rows, open, asked, unmount };
}

describe("the open row", () => {
  test("is closed until a key is open", () => {
    const { open } = createHarness();
    expect(open.getState().status).toBe("closed");
  });

  test("comes from the loaded rows without a read", async () => {
    const { query, open, asked } = createHarness();
    await settle();
    query.setOpenRow("2");
    expect(open.getState()).toMatchObject({ status: "shown", matches: true });
    expect(open.getState().row?.id).toBe(2);
    expect(asked).toEqual([]);
  });

  test("past the loaded rows is read once by its key", async () => {
    const { query, open, asked } = createHarness();
    await settle();
    query.setOpenRow("10");
    expect(open.getState().status).toBe("loading");
    await settle();
    expect(open.getState().row?.id).toBe(10);
    expect(asked).toEqual(["10"]);
  });

  test("a key no row holds is missing", async () => {
    const { query, open } = createHarness();
    await settle();
    query.setOpenRow("99");
    await settle();
    expect(open.getState().status).toBe("missing");
  });

  test("a row a filter removes stays shown, no longer matching", async () => {
    const { query, open } = createHarness();
    await settle();
    query.setOpenRow("1");
    query.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["paid"] },
    });
    await settle();
    await settle();
    expect(open.getState()).toMatchObject({ status: "shown", matches: false });
    expect(open.getState().row?.id).toBe(1);
  });

  test("without a row function, a row that isn't loaded is missing", async () => {
    const { query, open, asked } = createHarness(false);
    await settle();
    query.setOpenRow("10");
    await settle();
    expect(open.getState().status).toBe("missing");
    expect(asked).toEqual([]);
  });

  test("a key spelled another way names the same row", async () => {
    const { query, open, asked } = createHarness();
    await settle();
    query.setOpenRow("02");
    expect(query.getOpenRow()).toBe("2");
    expect(open.getState().row?.id).toBe(2);
    expect(asked).toEqual([]);
  });

  test("a read that fails says why, and a refresh asks again", async () => {
    const { query, rows, open, asked } = createHarness(true, true);
    await settle();
    query.setOpenRow("10");
    await settle();
    expect(open.getState()).toMatchObject({
      status: "failed",
      problem: { code: "query_timeout" },
    });
    rows.reload();
    await settle();
    expect(asked).toEqual(["10", "10"]);
  });

  test("a saved row replaces the one read by key", async () => {
    const { query, rows, open } = createHarness();
    await settle();
    query.setOpenRow("10");
    await settle();
    rows.patchRows(new Map([["10", { status: "refunded" }]]));
    expect(open.getState().row?.status).toBe("refunded");
  });

  test("opening a loaded row drops the read still asked for another", async () => {
    const { query, open, asked } = createHarness();
    await settle();
    query.setOpenRow("10");
    query.setOpenRow("2");
    await settle();
    expect(asked).toEqual(["10"]);
    expect(open.getState().row?.id).toBe(2);
  });

  test("a grid whose key cannot move still opens a loaded row", async () => {
    const def = {
      ...CONFORMANCE_DEF,
      key: "status",
    };
    const memory = createMemoryDataSource(def, CONFORMANCE_ROWS);
    const query = createQueryStore(def, memory.capabilities, defaultQuery(def));
    const rows = createRowStore(query, memory, 3);
    rows.subscribe(() => undefined);
    await settle();
    const open = createOpenRowStore(query, rows, memory, createMountedPanel());
    const key = String(rows.getState().rows[0].status);
    query.setOpenRow(key);
    expect(open.getState().status).toBe("shown");
  });

  test("without a mounted panel a row that isn't loaded is never read", async () => {
    const { query, open, asked, unmount } = createHarness();
    await settle();
    unmount();
    query.setOpenRow("10");
    await settle();
    expect(open.getState().status).toBe("loading");
    expect(asked).toEqual([]);
  });
});
