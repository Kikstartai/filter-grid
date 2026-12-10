import { describe, expect, test } from "bun:test";

import { settle } from "./grid-def.fixture.ts";
import {
  readRowKey,
  resolveKeyField,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { reorderRows } from "./reorder.ts";
import { createRowStore } from "./row-store.ts";
import { sortRows } from "./sort-rows.ts";

const CUSTOMERS_DEF: BaseGridDef = {
  id: "customers",
  key: "customer_no",
  fields: [
    { key: "customer_no", label: "Customer", type: "text" },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: [
        { value: "open", label: "Open" },
        { value: "done", label: "Done" },
      ],
    },
  ],
  defaultSort: [{ field: "rank", direction: "asc" }],
  laneField: "status",
  reorderField: "rank",
};

function listRows(): GridRow[] {
  return [
    { customer_no: "c-3", status: "open", rank: 1 },
    { customer_no: "c-1", status: "open", rank: 2 },
    { customer_no: "c-2", status: "done", rank: 3 },
  ];
}

describe("the key field", () => {
  test("a def without a key reads rows by id", () => {
    expect(resolveKeyField({})).toBe("id");
    expect(readRowKey({}, { id: "a", customer_no: "x" })).toBe("a");
  });

  test("a def with a key reads rows by that field", () => {
    expect(resolveKeyField(CUSTOMERS_DEF)).toBe("customer_no");
    expect(readRowKey(CUSTOMERS_DEF, listRows()[0])).toBe("c-3");
  });

  test("rows that tie on every sort column fall back to the key", () => {
    const tied = listRows().map((row) => ({ ...row, rank: 1 }));
    const sorted = sortRows(CUSTOMERS_DEF, tied, [
      { field: "rank", direction: "asc" },
    ]);
    expect(sorted.map((row) => row.customer_no)).toEqual(["c-1", "c-2", "c-3"]);
  });

  test("a numeric key breaks ties by number, not text", () => {
    const def: BaseGridDef = {
      ...CUSTOMERS_DEF,
      fields: CUSTOMERS_DEF.fields.map((field) =>
        field.key === "customer_no" ? { ...field, type: "integer" } : field,
      ),
    };
    const rows = [10, 9, 100].map((no) => ({ customer_no: no, rank: 1 }));
    const sorted = sortRows(def, rows, [{ field: "rank", direction: "asc" }]);
    expect(sorted.map((row) => row.customer_no)).toEqual([9, 10, 100]);
    const changed = reorderRows("rank", "customer_no", rows, {
      id: "100",
      index: 0,
      after: null,
      before: "9",
    });
    expect(changed.map((row) => [row.customer_no, row.rank])).toEqual([
      [100, 0],
    ]);
  });

  test("a memory source changes and reorders rows found by the key", async () => {
    const source = createMemoryDataSource(CUSTOMERS_DEF, listRows());
    const updated = await source.moveRow({
      key: "c-1",
      lane: "done",
      after: null,
      before: null,
      writes: [{ id: "c-1", expected: 2, rank: 2, lane: "done" }],
    });
    expect(updated).toEqual([{ customer_no: "c-1", status: "done", rank: 2 }]);
    const changed = await source.moveRow({
      key: "c-2",
      after: null,
      before: "c-3",
      writes: [
        { id: "c-2", expected: 3, rank: 0 },
        { id: "c-3", expected: 1, rank: 1 },
      ],
    });
    expect(changed.map((row) => [row.customer_no, row.rank])).toEqual([
      ["c-2", 0],
    ]);
    await expect(
      source.moveRow({
        key: "missing",
        lane: "done",
        after: null,
        before: null,
        writes: [{ id: "missing", expected: 1, rank: 1, lane: "done" }],
      }),
    ).rejects.toThrow();
  });

  test("reorderRows finds the moved row and its neighbour by the key", () => {
    const changed = reorderRows("rank", "customer_no", listRows(), {
      id: "c-3",
      index: 2,
      after: "c-2",
      before: null,
    });
    expect(changed.map((row) => [row.customer_no, row.rank])).toEqual([
      ["c-3", 4],
    ]);
  });

  test("a row store patches, removes and inserts rows by the key", async () => {
    const source = createMemoryDataSource(CUSTOMERS_DEF, listRows());
    const store = createQueryStore(
      CUSTOMERS_DEF,
      listGridCapabilities(CUSTOMERS_DEF, true),
      defaultQuery(CUSTOMERS_DEF),
    );
    const rowStore = createRowStore(store, source, 50);
    rowStore.subscribe(() => undefined);
    await settle();
    const keys = () => rowStore.getState().rows.map((row) => row.customer_no);
    expect(keys()).toEqual(["c-3", "c-1", "c-2"]);
    rowStore.patchRow("c-1", { status: "done" });
    expect(rowStore.getState().rows[1]?.status).toBe("done");
    const moved = rowStore.getState().rows[0];
    rowStore.removeRow("c-3");
    expect(keys()).toEqual(["c-1", "c-2"]);
    rowStore.insertRow(2, moved);
    expect(keys()).toEqual(["c-1", "c-2", "c-3"]);
  });
});
