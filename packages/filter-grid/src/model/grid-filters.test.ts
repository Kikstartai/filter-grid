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
  sorts: ["created_at", "total", "name", "gone", "total"],
  filters: [
    "region",
    "gone",
    { field: "status", label: "State", shown: true },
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

describe("a control that writes one operator", () => {
  test("fixes the filter's operator, so no operator menu is offered", () => {
    const def: BaseGridDef = {
      ...TEST_DEF,
      filters: [
        { field: "status", control: "toggle" },
        { field: "total", control: "slider", min: 0, max: 9 },
        "region",
      ],
    };
    expect(listGridFilters(def).map((filter) => filter.operator)).toEqual([
      "in",
      "between",
      undefined,
    ]);
  });
});

describe("the def's filters", () => {
  test("keep their order, take label and filter type from the field, and drop an entry naming no field or a repeat", () => {
    expect(listGridFilters(MARKED)).toEqual([
      {
        field: "region",
        label: "Region",
        shown: false,
        periods: [],
        required: false,
        initialValues: [],
      },
      {
        field: "status",
        label: "State",
        shown: true,
        periods: [],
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
    expect(listFilterOps(["eq", "between"], fixed)).toEqual(["between"]);
    expect(listFilterOps(["eq"], fixed)).toEqual([]);
    expect(listFilterOps(["eq", "between"], region)).toEqual(["eq", "between"]);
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

describe("the def's sorts", () => {
  test("are its fields in its order, once each, worded by their type, and a key naming no field is dropped", () => {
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

  test("a list field named in them is no sort, since it has no order", () => {
    const def: BaseGridDef = {
      ...MARKED,
      fields: [
        ...MARKED.fields,
        { key: "labels", label: "Labels", type: "array" },
      ],
      sorts: ["labels", "total"],
    };
    expect(listGridCapabilities(def, true).sortFields).not.toContain("labels");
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
      { field: "status", op: "in", values: ["open"] },
    ]);
    const chosen = {
      ...base,
      filters: [{ field: "status", op: "in" as const, values: ["done"] }],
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
      filter: { field: "region", op: "in", values: ["north"] },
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
