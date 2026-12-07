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
  listGridFilters,
  resolveSeedOp,
  resolveStartingOp,
  seedGridFilter,
} from "./grid-filters.ts";
import { OPERATORS } from "./operators.ts";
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
    "status",
    { field: "region", parked: true },
    { field: "name", initialValues: ["acme"] },
    { field: "total", initialValues: ["1", "9"] },
    { field: "note", operator: "blank", parked: true },
    { field: "number", required: true, initialValues: ["5"] },
    "customer",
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
        { field: "note", parked: true },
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

  test("one seed value on a number or a date is an equality, never a half range or a period", () => {
    expect(resolveSeedOp([...OPERATORS.number], ["5"])).toBe("eq");
    expect(resolveSeedOp([...OPERATORS.date], ["2024-01-01"])).toBe("eq");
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
        features: { options },
        capabilities: CAPABILITIES,
      }).map((item) => item.field);
    expect(keys(true)).toContain("customer");
    expect(keys(false)).not.toContain("customer");
    expect(keys(false)).toContain("status");
    expect(isLookupField(fieldOf("customer"))).toBe(true);
    expect(isLookupField(fieldOf("status"))).toBe(false);
    expect(isLookupField(fieldOf("status"), "combobox")).toBe(true);
    expect(isFilterOffered(fieldOf("customer"), { options: false })).toBe(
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

  test("are every unparked filter, plus the required and the active ones", () => {
    expect(
      listShownFilters({
        offered,
        picked: null,
        active: ["region"],
        dropping: [],
      }),
    ).toEqual(["status", "name", "total", "number", "customer", "region"]);
    expect(
      listShownFilters({
        offered,
        picked: ["status"],
        active: [],
        dropping: [],
      }),
    ).toEqual(["status", "number"]);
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
    expect(
      listLocalOptions(field, options, "").map((item) => item.value),
    ).toEqual(["a", "l", "z"]);
    expect(
      listLocalOptions(field, options, "li").map((item) => item.value),
    ).toEqual(["l"]);
    const yesNo: BaseFieldDef = {
      key: "paid",
      label: "Paid",
      type: "boolean",
      options: [
        { value: "true", label: "Yes" },
        { value: "false", label: "No" },
      ],
    };
    expect(listLocalOptions(yesNo, yesNo.options!, "ye")).toEqual([
      { value: "true", label: "Yes" },
    ]);
  });
});
