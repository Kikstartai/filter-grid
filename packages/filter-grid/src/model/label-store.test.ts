import { describe, expect, test } from "bun:test";

import { createGridSource, type OptionSearch } from "./data-source.ts";
import type { BaseGridDef } from "./grid-def.ts";
import { offerAll, settle } from "./grid-def.fixture.ts";
import { labelKey } from "./format.ts";
import { createLabelStore } from "./label-store.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";

const DEF: BaseGridDef = offerAll({
  id: "labels",
  defaultSort: [{ field: "id", direction: "asc" }],
  fields: [
    { key: "id", label: "ID", type: "id" },
    {
      key: "customer_id",
      label: "Customer",
      type: "text",
      lookup: { labelField: "customer_name" },
    },
    {
      key: "owner_id",
      label: "Owner",
      type: "text",
      lookup: { labelField: "owner_name" },
    },
    { key: "customer_name", label: "Customer name", type: "text" },
    { key: "owner_name", label: "Owner name", type: "text" },
  ],
});

const CUSTOMERS = Array.from({ length: 20 }, (_, at) => `c${at + 1}`);

describe("the label store", () => {
  test("twenty selected values make one option request per field, and a known label is not asked again", async () => {
    const calls: [string, OptionSearch][] = [];
    const source = createGridSource(DEF, {
      getRows: async () => ({ rows: [], nextCursor: null }),
      getOptions: async (field, search) => {
        calls.push([field, search]);
        return (search.values ?? []).map((value) => ({
          value,
          label: `${field}:${value}`,
        }));
      },
    });
    const store = createQueryStore(DEF, source.capabilities, {
      ...defaultQuery(DEF),
      filters: [
        { field: "customer_id", op: "in", values: CUSTOMERS },
        { field: "owner_id", op: "in", values: ["o1", "o2"] },
      ],
    });
    const labels = createLabelStore(store, source);
    labels.subscribe(() => undefined);
    await settle();
    expect(calls).toEqual([
      ["customer_id", { values: CUSTOMERS }],
      ["owner_id", { values: ["o1", "o2"] }],
    ]);
    expect(labels.getState()[labelKey("customer_id", "c20")]).toBe(
      "customer_id:c20",
    );
    store.dispatch({
      type: "setFilter",
      filter: { field: "customer_id", op: "in", values: ["c1", "c21"] },
      at: 0,
    });
    await settle();
    expect(calls.slice(2)).toEqual([["customer_id", { values: ["c21"] }]]);
  });
});
