import { describe, expect, test } from "bun:test";

import {
  listFilterDefOps,
  listFilterDefs,
  listSortDefs,
  resolveFilterField,
  withRequiredFilters,
  type FilterDef,
} from "./filter-defs.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import type { BaseGridDef } from "./grid-def.ts";

const MARKED: BaseGridDef = {
  ...TEST_DEF,
  fields: TEST_DEF.fields.map((field) => ({
    ...field,
    sortable: ["total", "created_at", "name"].includes(field.key),
    filterable: ["status", "created_at"].includes(field.key),
  })),
};

describe("filter defs", () => {
  test("the provider's defs win, in their order, and a def naming no field is dropped", () => {
    const filters: FilterDef[] = [
      { name: "region", type: "choice", label: "Area" },
      { name: "gone", type: "text", label: "Gone" },
      { name: "status", type: "choice", label: "State", initialHidden: true },
    ];
    expect(listFilterDefs(MARKED, filters).map((item) => item.name)).toEqual([
      "region",
      "status",
    ]);
  });

  test("without defs, each filterable field is one, in the def's order, typed by its filter type", () => {
    expect(listFilterDefs(MARKED, [])).toEqual([
      { name: "created_at", type: "date", label: "Created" },
      { name: "status", type: "choice", label: "Status" },
    ]);
    expect(listFilterDefs(TEST_DEF, [])).toEqual([]);
  });

  test("a fixed operator is the only one offered, and none when the grid does not allow it", () => {
    const def: FilterDef = {
      name: "total",
      type: "number",
      label: "Total",
      operator: "between",
    };
    expect(listFilterDefOps(["equals", "between"], def)).toEqual(["between"]);
    expect(listFilterDefOps(["equals"], def)).toEqual([]);
    expect(
      listFilterDefOps(["equals", "between"], { ...def, operator: undefined }),
    ).toEqual(["equals", "between"]);
  });

  test("the def's label and items replace the field's", () => {
    const [region] = TEST_DEF.fields.filter((field) => field.key === "region");
    const items = [{ value: "north", label: "Up north" }];
    expect(
      resolveFilterField(region, {
        name: "region",
        type: "choice",
        label: "Area",
        items,
      }),
    ).toMatchObject({ key: "region", label: "Area", options: items });
  });
});

describe("sort defs", () => {
  test("the provider's defs win; without them each sortable field is one, typed for its directions", () => {
    expect(
      listSortDefs(MARKED, [
        { name: "total", label: "Amount", type: "number" },
      ]),
    ).toEqual([{ name: "total", label: "Amount", type: "number" }]);
    expect(listSortDefs(MARKED, [])).toEqual([
      { name: "created_at", label: "Created", type: "date" },
      { name: "total", label: "Total", type: "number" },
      { name: "name", label: "Name", type: "text" },
    ]);
  });
});

describe("a required filter", () => {
  test("comes back with its initial values whenever the query lost it, and leaves a query that has it alone", () => {
    const capabilities = listGridCapabilities(TEST_DEF, true);
    const filters: FilterDef[] = [
      {
        name: "status",
        type: "choice",
        label: "Status",
        required: true,
        initialValues: ["open"],
      },
    ];
    const base = defaultQuery(TEST_DEF);
    expect(
      withRequiredFilters(TEST_DEF, base, filters, capabilities).filters,
    ).toEqual([{ field: "status", op: "any_of", values: ["open"] }]);
    const chosen = {
      ...base,
      filters: [{ field: "status", op: "any_of" as const, values: ["done"] }],
    };
    expect(withRequiredFilters(TEST_DEF, chosen, filters, capabilities)).toBe(
      chosen,
    );
  });
});

describe("a required filter in the query store", () => {
  const capabilities = listGridCapabilities(TEST_DEF, true);
  const required: FilterDef[] = [
    {
      name: "status",
      type: "choice",
      label: "Status",
      required: true,
      initialValues: ["open"],
    },
  ];

  test("Reset keeps it in the same change and still pushes a history entry", () => {
    const store = createQueryStore(
      TEST_DEF,
      capabilities,
      defaultQuery(TEST_DEF),
      "table",
      false,
      (query) => withRequiredFilters(TEST_DEF, query, required, capabilities),
    );
    const seen: string[] = [];
    store.subscribe(() =>
      seen.push(
        store
          .getQuery()
          .filters.map((filter) => filter.field)
          .join(","),
      ),
    );
    store.dispatch({
      type: "setFilter",
      filter: { field: "region", op: "any_of", values: ["north"] },
    });
    store.dispatch({ type: "reset" });
    expect(seen).toEqual(["status,region", "status"]);
    expect(store.getHistoryWrite()).toBe("push");
  });

  test("a required filter with no values to seed is left out rather than emptying the query", () => {
    const empty: FilterDef[] = [{ ...required[0], initialValues: [] }];
    const base = defaultQuery(TEST_DEF);
    expect(withRequiredFilters(TEST_DEF, base, empty, capabilities)).toBe(base);
  });
});
