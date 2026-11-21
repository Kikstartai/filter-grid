import { describe, expect, test } from "bun:test";

import { settle } from "./grid-def.fixture.ts";
import {
  readRowKey,
  resolveKeyField,
  type BaseGridDef,
  type GridRow,
} from "./grid-def.ts";
import { memoryCapabilities, createMemorySource } from "./memory-source.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { reorderRows } from "./reorder.ts";
import { createFeed } from "./row-feed.ts";
import { sortRows } from "./sort-rows.ts";
import { normalizeStoredGridDef } from "./stored-def.ts";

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
    { key: "rank", label: "Rank", type: "integer" },
  ],
  defaultSort: [{ field: "rank", direction: "asc" }],
  aggregateBy: ["status"],
  laneField: "status",
  orderField: "rank",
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
      [9, 2],
      [10, 3],
    ]);
  });

  test("a memory source changes and reorders rows found by the key", async () => {
    const source = createMemorySource(CUSTOMERS_DEF, listRows());
    const updated = await source.changeLane("c-1", "done");
    expect(updated).toEqual({ customer_no: "c-1", status: "done", rank: 2 });
    const changed = await source.reorderRow({
      id: "c-2",
      index: 0,
      after: null,
      before: "c-3",
    });
    expect(changed.map((row) => [row.customer_no, row.rank])).toEqual([
      ["c-2", 1],
      ["c-3", 2],
      ["c-1", 3],
    ]);
    await expect(source.changeLane("missing", "done")).rejects.toThrow();
  });

  test("reorderRows finds the moved row and its neighbour by the key", () => {
    const changed = reorderRows("rank", "customer_no", listRows(), {
      id: "c-3",
      index: 2,
      after: "c-2",
      before: null,
    });
    expect(changed.map((row) => [row.customer_no, row.rank])).toEqual([
      ["c-1", 1],
      ["c-2", 2],
      ["c-3", 3],
    ]);
  });

  test("a feed patches, removes and inserts rows by the key", async () => {
    const source = createMemorySource(CUSTOMERS_DEF, listRows());
    const store = createQueryStore(
      CUSTOMERS_DEF,
      memoryCapabilities(CUSTOMERS_DEF),
      defaultQuery(CUSTOMERS_DEF),
    );
    const feed = createFeed(store, source, 50);
    feed.subscribe(() => undefined);
    await settle();
    const keys = () => feed.getState().rows.map((row) => row.customer_no);
    expect(keys()).toEqual(["c-3", "c-1", "c-2"]);
    feed.patchRow("c-1", { status: "done" });
    expect(feed.getState().rows[1]?.status).toBe("done");
    const moved = feed.getState().rows[0];
    feed.removeRow("c-3");
    expect(keys()).toEqual(["c-1", "c-2"]);
    feed.insertRow(2, moved);
    expect(keys()).toEqual(["c-1", "c-2", "c-3"]);
  });
});

describe("a stored def's key", () => {
  const stored = (extra: Record<string, unknown>) => ({
    id: "customers",
    fields: [
      { key: "customer_no", label: "Customer", type: "text" },
      { key: "rank", label: "Rank", type: "integer" },
    ],
    defaultSort: [{ field: "rank", direction: "asc" }],
    indexes: [{ filter: [], sort: ["rank"] }],
    ...extra,
  });

  test("a key naming a field is read back", () => {
    const result = normalizeStoredGridDef(stored({ key: "customer_no" }));
    expect(result.ok && result.def.key).toBe("customer_no");
  });

  test("without a key the grid still needs an id field", () => {
    expect(normalizeStoredGridDef(stored({}))).toEqual({
      ok: false,
      problems: [
        {
          code: "stored_unknown_field",
          params: { path: "fields", field: "id" },
        },
      ],
    });
  });

  test("a key naming no field is refused", () => {
    const result = normalizeStoredGridDef(stored({ key: "nope" }));
    expect(result.ok).toBe(false);
  });
});
