import { describe, expect, test } from "bun:test";

import { CONFORMANCE_DEF, CONFORMANCE_ROWS } from "./conformance.ts";
import { settle } from "./grid-def.fixture.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { createOpenRowStore } from "./open-row.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore } from "./row-store.ts";

function createHarness(features = true) {
  const memory = createMemoryDataSource(CONFORMANCE_DEF, CONFORMANCE_ROWS);
  const asked: string[] = [];
  const source = {
    ...memory,
    features: { ...memory.features, row: features },
    fetchRow: (key: string, signal: AbortSignal) => {
      asked.push(key);
      return memory.fetchRow(key, signal);
    },
  };
  const query = createQueryStore(
    CONFORMANCE_DEF,
    source.capabilities,
    defaultQuery(CONFORMANCE_DEF),
  );
  const rows = createRowStore(query, source, 3);
  const open = createOpenRowStore(query, rows, source);
  rows.subscribe(() => undefined);
  open.subscribe(() => undefined);
  return { query, rows, open, asked };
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
});
