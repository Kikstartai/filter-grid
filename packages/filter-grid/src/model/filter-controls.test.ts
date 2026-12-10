import { describe, expect, test } from "bun:test";

import { listGridCapabilities } from "./capabilities.ts";
import {
  isFilterOffered,
  isLookupField,
  listLocalOptions,
  listOfferedFilters,
  listShownFilters,
  normalizeSearchInput,
  normalizeTextInput,
  planShownChange,
  resolveShownFilters,
  toggleShownFilter,
} from "./filter-controls.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import type { BaseFieldDef, BaseGridDef } from "./grid-def.ts";
import {
  getGridFilter,
  listFieldFilterOps,
  listGridFilters,
  resolveSeedOp,
  resolveStartingOp,
  seedGridFilter,
} from "./grid-filters.ts";
import { listUserCapabilities, toLiteralQuery } from "./literal-filters.ts";
import { OPERATORS } from "./operators.ts";
import { defaultQuery, listAvailability } from "./query-actions.ts";
import { normalizeQuery } from "./query-store.ts";
import { decodeQuery } from "./query-url.ts";
import { SEARCH_MAX_LENGTH } from "./query-validate.ts";
import { TEXT_MAX_LENGTH } from "./query-state.ts";

const CUSTOMER: BaseFieldDef = {
  key: "customer",
  label: "Customer",
  type: "id",
  lookup: { labelField: "customer_name" },
};

const DEF: BaseGridDef = {
  ...TEST_DEF,
  fields: [...TEST_DEF.fields, CUSTOMER],
  filters: [
    { field: "status", shown: true },
    "region",
    { field: "name", shown: true, initialValues: ["acme"] },
    { field: "total", shown: true, initialValues: ["1", "9"] },
    { field: "note", operator: "blank" },
    { field: "number", required: true, initialValues: ["5"] },
    { field: "customer", shown: true },
  ],
};

const CAPABILITIES = listGridCapabilities(DEF, true);

function fieldOf(key: string): BaseFieldDef {
  const field = DEF.fields.find((item) => item.key === key);
  if (!field) {
    throw new Error(key);
  }
  return field;
}

describe("the starting operator", () => {
  test("is the filter type's usual one, the first open one when it is closed", () => {
    expect(
      resolveStartingOp(fieldOf("name"), [{ op: "eq" }, { op: "contains" }]),
    ).toBe("contains");
    expect(
      resolveStartingOp(fieldOf("total"), [
        { op: "eq" },
        { op: "between", disabled: true },
      ]),
    ).toBe("eq");
    expect(resolveStartingOp(fieldOf("status"), [])).toBe("in");
  });

  test("a seed takes the first operator that holds its values whole, or the one the def fixes", () => {
    const seed = (key: string) =>
      seedGridFilter(DEF, getGridFilter(DEF, key)!, CAPABILITIES);
    expect(seed("name")).toEqual({
      field: "name",
      op: "eq",
      value: "acme",
    });
    expect(seed("total")).toEqual({
      field: "total",
      op: "between",
      min: "1",
      max: "9",
    });
    expect(seed("note")).toEqual({ field: "note", op: "blank" });
    expect(seed("status")).toBeNull();
  });

  test("no initial values seed nothing, and a fixed operator seeds whatever it holds", () => {
    const def: BaseGridDef = {
      ...TEST_DEF,
      filters: [
        "note",
        { field: "total", operator: "between", initialValues: ["10"] },
        { field: "status", operator: "in" },
      ],
    };
    const capabilities = listGridCapabilities(def, true);
    const seed = (key: string) =>
      seedGridFilter(def, getGridFilter(def, key)!, capabilities);
    expect(seed("note")).toBeNull();
    expect(seed("total")).toEqual({
      field: "total",
      op: "between",
      min: "10",
      max: null,
    });
    expect(seed("status")).toBeNull();
  });

  test("one seed value on a number is an equality and on a date on or after, never a period", () => {
    expect(resolveSeedOp([...OPERATORS.number], ["5"])).toBe("eq");
    expect(resolveSeedOp([...OPERATORS.date], ["2024-01-01"])).toBe("gte");
    expect(resolveSeedOp([...OPERATORS.text], ["open"])).toBe("eq");
    expect(resolveSeedOp([...OPERATORS.choice], ["a", "b"])).toBe("in");
    expect(resolveSeedOp(["in_period"], ["last-7-days"])).toBe("in_period");
    expect(resolveSeedOp([...OPERATORS.date], ["last-7-days"])).toBe(
      "in_period",
    );
    expect(resolveSeedOp([...OPERATORS.text], [])).toBeNull();
    expect(resolveSeedOp(["between"], ["5"])).toBeNull();
  });
});

describe("the offered filters", () => {
  test("a lookup with no options function and no values of its own is not offered", () => {
    const keys = (options: boolean) =>
      listOfferedFilters(DEF, {
        features: { getOptions: options },
        capabilities: CAPABILITIES,
      }).map((item) => item.field);
    expect(keys(true)).toContain("customer");
    expect(keys(false)).not.toContain("customer");
    expect(keys(false)).toContain("status");
    expect(isLookupField(fieldOf("customer"))).toBe(true);
    expect(isLookupField(fieldOf("status"))).toBe(false);
    expect(isLookupField(fieldOf("status"), "combobox")).toBe(true);
    expect(isFilterOffered(fieldOf("customer"), { getOptions: false })).toBe(
      false,
    );
  });
});

describe("the shown filters", () => {
  const offered = listGridFilters(DEF);

  test("an active filter forces its control after the chosen ones, and a field no longer allowed drops out", () => {
    expect(
      resolveShownFilters(["a", "b", "c"], ["b"], ["c", "b", "x"]),
    ).toEqual(["b", "c"]);
    expect(resolveShownFilters(["a"], ["a", "gone"], [])).toEqual(["a"]);
  });

  test("checking appends a field and unchecking removes it", () => {
    expect(toggleShownFilter(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleShownFilter(["a", "b"], "a", false)).toEqual(["b"]);
  });

  test("are every filter the def marks shown, plus the required and the active ones", () => {
    expect(
      listShownFilters({
        offered,
        picked: null,
        active: ["region"],
        dropping: [],
      }),
    ).toEqual(["status", "name", "total", "customer", "number", "region"]);
    expect(
      listShownFilters({
        offered,
        picked: ["status"],
        active: [],
        dropping: [],
      }),
    ).toEqual(["status", "number"]);
  });

  test("a def with no filter marked shown shows only its required and active ones", () => {
    const quiet: BaseGridDef = {
      ...DEF,
      filters: ["status", "region", { field: "number", required: true }],
    };
    expect(
      listShownFilters({
        offered: listGridFilters(quiet),
        picked: null,
        active: ["region"],
        dropping: [],
      }),
    ).toEqual(["number", "region"]);
  });

  test("a change is one batch: a filter taken out drops its value and one put in seeds its initial values", () => {
    const state = {
      offered,
      picked: ["status", "region"],
      active: ["region"],
      dropping: [],
    };
    const change = planShownChange(
      DEF,
      CAPABILITIES,
      state,
      ["status", "name"],
      false,
    );
    expect(change.kept).toEqual(["status", "name", "number"]);
    expect(change.removed).toEqual(["region"]);
    expect(change.action).toEqual({
      type: "batch",
      actions: [
        { type: "removeFilter", field: "region" },
        {
          type: "setFilter",
          filter: { field: "name", op: "eq", value: "acme" },
        },
      ],
    });
    expect(
      planShownChange(DEF, CAPABILITIES, state, ["status"], true).removed,
    ).toEqual([]);
  });
});

describe("the browser's own inputs", () => {
  test("a submitted search clears when empty, sets when valid and is refused otherwise", () => {
    expect(normalizeSearchInput("  ")).toEqual({ type: "clearSearch" });
    expect(normalizeSearchInput(" acme ")).toEqual({
      type: "setSearch",
      value: "acme",
    });
    expect(normalizeSearchInput("ab")).toBeNull();
    expect(normalizeSearchInput("a".repeat(SEARCH_MAX_LENGTH + 1))).toBeNull();
  });

  test("a text value is trimmed and cut to the text limit, and an empty one is none", () => {
    expect(normalizeTextInput("  x ")).toBe("x");
    expect(normalizeTextInput(" ")).toBeNull();
    expect(normalizeTextInput("a".repeat(TEXT_MAX_LENGTH + 5))).toHaveLength(
      TEXT_MAX_LENGTH,
    );
  });

  test("options the browser holds match like a source's: by label, in label order", () => {
    const options = [
      { value: "z", label: "Zulu" },
      { value: "a", label: "Alpha" },
      { value: "l", label: "Lima" },
    ];
    const field: BaseFieldDef = { ...fieldOf("status"), options };
    expect(listLocalOptions(field, "").map((item) => item.value)).toEqual([
      "a",
      "l",
      "z",
    ]);
    expect(listLocalOptions(field, "li").map((item) => item.value)).toEqual([
      "l",
    ]);
    const yesNo: BaseFieldDef = {
      key: "paid",
      label: "Paid",
      type: "boolean",
      options: [
        { value: "true", label: "Yes" },
        { value: "false", label: "No" },
      ],
    };
    expect(listLocalOptions(yesNo, "ye")).toEqual([
      { value: "true", label: "Yes" },
    ]);
  });
});

describe("a filter's narrowed operators", () => {
  const NARROW: BaseGridDef = {
    ...TEST_DEF,
    filters: [
      { field: "created_at", operators: ["between", "in_period"] },
      { field: "total", operators: ["gte"] },
      "status",
    ],
  };
  const user = listUserCapabilities(NARROW);
  const query = (search: string) =>
    normalizeQuery(
      NARROW,
      user,
      decodeQuery(NARROW, new URLSearchParams(search)),
    );

  test("are what the capabilities, the availability and the menu offer, in the def's order", () => {
    expect(listFieldFilterOps(NARROW, "created_at")).toEqual([
      "between",
      "in_period",
    ]);
    expect(user.filterOps.created_at).toEqual(["between", "in_period"]);
    expect(user.filterOps.total).toEqual(["gte"]);
    expect(listGridCapabilities(NARROW).filterOps.total).toEqual(["gte"]);
    expect(
      listAvailability(NARROW, defaultQuery(NARROW), user).filters.total.map(
        (entry) => entry.op,
      ),
    ).toEqual(["gte"]);
  });

  test("on or before a day of a datetime alone reaches the source as a between, and is allowed", () => {
    const def: BaseGridDef = {
      ...TEST_DEF,
      filters: [{ field: "created_at", operators: ["gte", "lte"] }],
    };
    expect(listGridCapabilities(def).filterOps.created_at).toEqual([
      "gte",
      "lte",
      "between",
    ]);
    const before = decodeQuery(
      def,
      new URLSearchParams("f.created_at.lte=2026-01-31"),
    );
    expect(
      normalizeQuery(def, listUserCapabilities(def), before).filters,
    ).toEqual([{ field: "created_at", op: "lte", value: "2026-01-31" }]);
  });

  test("a period alone is answered as between by the source but offered as a period only", () => {
    const def: BaseGridDef = {
      ...TEST_DEF,
      filters: [{ field: "created_at", operators: ["in_period"] }],
    };
    expect(listGridCapabilities(def).filterOps.created_at).toEqual(["between"]);
    expect(listUserCapabilities(def).filterOps.created_at).toEqual([
      "in_period",
    ]);
    const between = decodeQuery(
      def,
      new URLSearchParams("f.created_at.between=2026-01-01..2026-01-31"),
    );
    expect(
      normalizeQuery(def, listUserCapabilities(def), between).filters,
    ).toEqual([]);
  });

  test("a URL with an operator the filter does not offer, or one no longer offered, falls back to the default query", () => {
    expect(query("f.total.gte=5").filters).toEqual([
      { field: "total", op: "gte", value: "5" },
    ]);
    expect(query("f.total.lte=5")).toEqual(defaultQuery(NARROW));
    expect(query("f.status.none_of=open")).toEqual(defaultQuery(NARROW));
    expect(query("f.created_at.eq=2026-01-01")).toEqual(defaultQuery(NARROW));
  });

  test("a URL period the filter does not offer falls back, and one it offers is kept", () => {
    const def: BaseGridDef = {
      ...TEST_DEF,
      yearStart: 3,
      filters: [
        {
          field: "created_at",
          periods: ["today", { key: "fy", unit: "year", from: 0, to: 0 }],
        },
      ],
    };
    const capabilities = listUserCapabilities(def);
    const read = (search: string) =>
      normalizeQuery(
        def,
        capabilities,
        decodeQuery(def, new URLSearchParams(search)),
      );
    expect(read("f.created_at.in_period=fy").filters).toEqual([
      { field: "created_at", op: "in_period", period: "fy" },
    ]);
    expect(read("f.created_at.in_period=last-month")).toEqual(
      defaultQuery(def),
    );
    const resolved = toLiteralQuery(
      def,
      read("f.created_at.in_period=fy"),
      new Date("2026-12-08T12:00:00Z"),
      "UTC",
    );
    expect(resolved.filters).toEqual([
      {
        field: "created_at",
        op: "between",
        min: "2026-03-01T00:00:00+00:00",
        max: "2027-03-01T00:00:00+00:00",
        maxOpen: true,
      },
    ]);
  });
});
