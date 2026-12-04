import { describe, expect, test } from "bun:test";

import {
  listFilterOps,
  listGridFilters,
  listSortableFields,
  resolveFilterField,
  resolveSortType,
  withRequiredFilters,
} from "./grid-filters.ts";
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
  })),
  filters: [
    "region",
    "gone",
    { field: "status", label: "State", parked: true },
    "region",
  ],
};

function withRequired(initialValues: string[]): BaseGridDef {
  return {
    ...TEST_DEF,
    filters: [
      ...(TEST_DEF.filters ?? []).filter((entry) => entry !== "status"),
      { field: "status", required: true, initialValues },
    ],
  };
}

describe("the def's filters", () => {
  test("keep their order, take label and filter type from the field, and drop an entry naming no field or a repeat", () => {
    expect(listGridFilters(MARKED)).toEqual([
      {
        field: "region",
        label: "Region",
        parked: false,
        required: false,
        initialValues: [],
      },
      {
        field: "status",
        label: "State",
        parked: true,
        required: false,
        initialValues: [],
      },
    ]);
  });

  test("are the only filterable fields", () => {
    expect(Object.keys(listGridCapabilities(MARKED).filterOps)).toEqual([
      "region",
      "status",
    ]);
    expect(
      listGridCapabilities({ ...TEST_DEF, filters: undefined }).filterOps,
    ).toEqual({});
  });

  test("a fixed operator is the only one offered, and none when the grid does not allow it", () => {
    const [region] = listGridFilters(MARKED);
    const fixed = { ...region, operator: "between" as const };
    expect(listFilterOps(["equals", "between"], fixed)).toEqual(["between"]);
    expect(listFilterOps(["equals"], fixed)).toEqual([]);
    expect(listFilterOps(["equals", "between"], region)).toEqual([
      "equals",
      "between",
    ]);
  });

  test("the entry's label replaces the field's", () => {
    const [region] = TEST_DEF.fields.filter((field) => field.key === "region");
    const [, status] = listGridFilters(MARKED);
    expect(resolveFilterField(region, status)).toMatchObject({
      key: "region",
      label: "State",
    });
  });
});

describe("sortable fields", () => {
  test("are the fields marked sortable, in field order, worded by their type", () => {
    expect(
      listSortableFields(MARKED).map((field) => [
        field.key,
        resolveSortType(field),
      ]),
    ).toEqual([
      ["created_at", "date"],
      ["total", "number"],
      ["name", "text"],
    ]);
  });

  test("only they, the default order's field and manual order sort", () => {
    expect(listGridCapabilities(MARKED, true).sortFields).toEqual([
      "created_at",
      "total",
      "name",
    ]);
  });
});

describe("a required filter", () => {
  test("comes back with its initial values whenever the query lost it, and leaves a query that has it alone", () => {
    const def = withRequired(["open"]);
    const capabilities = listGridCapabilities(def, true);
    const base = defaultQuery(def);
    expect(withRequiredFilters(def, base, capabilities).filters).toEqual([
      { field: "status", op: "any_of", values: ["open"] },
    ]);
    const chosen = {
      ...base,
      filters: [{ field: "status", op: "any_of" as const, values: ["done"] }],
    };
    expect(withRequiredFilters(def, chosen, capabilities)).toBe(chosen);
  });
});

describe("a required filter in the query store", () => {
  const def = withRequired(["open"]);
  const capabilities = listGridCapabilities(def, true);

  test("Reset keeps it in the same change and still pushes a history entry", () => {
    const store = createQueryStore(
      def,
      capabilities,
      defaultQuery(def),
      "table",
      false,
      (query) => withRequiredFilters(def, query, capabilities),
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
    const empty = withRequired([]);
    const base = defaultQuery(empty);
    expect(
      withRequiredFilters(empty, base, listGridCapabilities(empty, true)),
    ).toBe(base);
  });
});
