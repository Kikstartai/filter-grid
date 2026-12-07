import { describe, expect, test } from "bun:test";

import type { DataSourceCapabilities } from "./capabilities.ts";
import {
  createTestSource,
  settle,
  TEST_DEF,
  TEST_SEARCH_FIELDS,
  UNTIERED,
} from "./grid-def.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createFacetStore, sumFacetCounts } from "./summary-stores.ts";
import {
  listCountedFacetFields,
  listFacetFields,
  type BaseFieldDef,
} from "./grid-def.ts";
import { listFacetQueryFields } from "./query-object.ts";
import { listKeptValues } from "./match-row.ts";
import type { Filter } from "./query-state.ts";

const SERVER: DataSourceCapabilities = {
  ...UNTIERED,
  holdsAllRows: false,
  allows: () => true,
  filterOps: {},
  sortFields: ["created_at"],
  searchFields: TEST_SEARCH_FIELDS,
};

describe("the facet store", () => {
  test("it asks only for the fields a mounted panel watches, and nothing with no panel", async () => {
    const asked: string[][] = [];
    const source = createTestSource(SERVER, {
      fetchFacets: async (_query, fields) => {
        asked.push(fields);
        return fields.map((field) => ({ field, value: "x", count: 1 }));
      },
    });
    const store = createQueryStore(TEST_DEF, SERVER, defaultQuery(TEST_DEF));
    const facets = createFacetStore(store, source);
    facets.subscribe(() => undefined);
    await settle();
    expect(asked).toEqual([]);
    const stopRegion = facets.watch("region");
    await settle();
    expect(asked).toEqual([["region"]]);
    const stopStatus = facets.watch("status");
    facets.watch("status");
    await settle();
    expect(asked).toEqual([["region"], ["status", "region"]]);
    stopRegion();
    stopStatus();
    store.dispatch({
      type: "setFilter",
      filter: { field: "name", op: "contains", value: "ann" },
      at: 0,
    });
    await settle();
    expect(asked).toEqual([["region"], ["status", "region"], ["status"]]);
  });
});

describe("a list field's facet", () => {
  const LABELS: BaseFieldDef = {
    key: "labels",
    label: "Labels",
    type: "array",
    options: [
      { value: "x", label: "X" },
      { value: "y", label: "Y" },
    ],
  };
  const STATUS: BaseFieldDef = {
    key: "status",
    label: "Status",
    type: "enum",
    options: [{ value: "open", label: "Open" }],
  };

  test("is a facet field that is never counted, so no source is asked for it", () => {
    const def = { ...TEST_DEF, fields: [LABELS, STATUS] };
    expect(listFacetFields(def).map((field) => field.key)).toEqual([
      "labels",
      "status",
    ]);
    expect(listCountedFacetFields(def).map((field) => field.key)).toEqual([
      "status",
    ]);
    expect(() => listFacetQueryFields(def, ["labels"])).toThrow(
      expect.objectContaining({ code: "unknown_field" }),
    );
    expect(
      sumFacetCounts(STATUS, [{ field: "status", value: "open", count: 3 }]),
    ).toBe(3);
  });

  test("shows a value pressed when the list filter keeps a row holding it", () => {
    const filters: Filter[] = [{ field: "labels", op: "in", values: ["y"] }];
    expect(listKeptValues(LABELS, filters, ["x", "y"])).toEqual(["y"]);
    expect(
      listKeptValues(
        LABELS,
        [{ field: "labels", op: "none_of", values: ["y"] }],
        ["x", "y"],
      ),
    ).toEqual(["x"]);
  });
});
