import { describe, expect, test } from "bun:test";

import { TEST_DEF } from "./grid-def.fixture.ts";
import {
  DEFAULT_MAX_VALUES,
  FIELD_TYPES,
  getLaneField,
  listFacetFields,
  getFieldLabel,
  hasFixedValues,
  isDateType,
  isDefaultSort,
  isNumberType,
  isRangeType,
  listSearchFields,
  isFieldKey,
  listPanelSections,
  listTotalFields,
  resolveMaxValues,
  type BaseFieldDef,
  type BaseGridDef,
} from "./grid-def.ts";
import type { PresetViewDef } from "./preset-views.ts";
import { validateGridDef } from "./grid-def-validate.ts";
import { getWideField } from "./query.fixture.ts";

describe("the parts of a grid def", () => {
  const field = (patch: Partial<BaseFieldDef>): BaseFieldDef => ({
    key: "k",
    label: "K",
    type: "text",
    ...patch,
  });

  test("a range type is a date or a number type", () => {
    for (const type of FIELD_TYPES) {
      expect(isRangeType(type)).toBe(isDateType(type) || isNumberType(type));
    }
    expect(isDateType("datetime")).toBe(true);
    expect(isNumberType("money")).toBe(true);
    expect(isRangeType("text")).toBe(false);
  });

  test("a label falls back to the key, and the facet fields are the ones with options", () => {
    expect(getFieldLabel(TEST_DEF, "status")).toBe("Status");
    expect(getFieldLabel(TEST_DEF, "missing")).toBe("missing");
    expect(getLaneField(TEST_DEF)?.key).toBe("status");
    expect(getLaneField({ ...TEST_DEF, laneField: undefined })).toBeNull();
    expect(listFacetFields(TEST_DEF).map((field) => field.key)).toEqual([
      "status",
      "region",
    ]);
  });

  test("a search field that is not a text, choice or number field of the grid is refused", () => {
    expect(validateGridDef(TEST_DEF)).toBeNull();
    expect(
      validateGridDef({
        ...TEST_DEF,
        searchFields: ["name", "created_at"],
      }),
    ).toEqual({
      code: "invalid_search_field",
      params: { grid: "things", field: "created_at" },
    });
    expect(
      validateGridDef({ ...TEST_DEF, searchFields: ["missing"] })?.params,
    ).toEqual({ grid: "things", field: "missing" });
  });

  test("a group that names no field, a field that cannot group, or a field twice is refused", () => {
    expect(
      validateGridDef({ ...TEST_DEF, groups: ["status", "name"] }),
    ).toBeNull();
    for (const key of ["missing", "id", "total", "created_at", "status"]) {
      expect(validateGridDef({ ...TEST_DEF, groups: ["status", key] })).toEqual(
        {
          code: "invalid_group_field",
          params: { grid: "things", field: key },
        },
      );
    }
  });

  test("a slider, a toggle and a switch are accepted on the fields they draw", () => {
    const def = {
      ...TEST_DEF,
      fields: [
        ...TEST_DEF.fields,
        { key: "paid", label: "Paid", type: "boolean" as const },
      ],
      filters: [
        { field: "total", control: "slider" as const, min: 0, max: 500 },
        {
          field: "number",
          control: "slider" as const,
          min: 1,
          max: 9,
          step: 2,
        },
        { field: "status", control: "toggle" as const },
        { field: "paid", control: "toggle" as const },
        { field: "paid", control: "switch" as const },
      ],
    };
    expect(validateGridDef(def)).toBeNull();
  });

  test("a control its field cannot take, or a slider without bounds or on another operator, is refused as invalid_filter_control", () => {
    const refused = (filter: Record<string, unknown>) =>
      validateGridDef({
        ...TEST_DEF,
        filters: ["status", filter as { field: string }],
      });
    const cases: [Record<string, unknown>, string, string][] = [
      [{ field: "name", control: "slider", min: 0, max: 9 }, "name", "slider"],
      [{ field: "total", control: "slider" }, "total", "slider"],
      [{ field: "total", control: "slider", min: 0 }, "total", "slider"],
      [
        { field: "total", control: "slider", min: 5, max: 5 },
        "total",
        "slider",
      ],
      [
        { field: "total", control: "slider", min: 0, max: 9, step: 0 },
        "total",
        "slider",
      ],
      [
        { field: "total", control: "slider", min: 0, max: 9, operator: "gte" },
        "total",
        "slider",
      ],
      [
        { field: "status", control: "toggle", operator: "not_in" },
        "status",
        "toggle",
      ],
      [{ field: "name", control: "toggle" }, "name", "toggle"],
      [{ field: "id", control: "toggle" }, "id", "toggle"],
      [{ field: "status", control: "switch" }, "status", "switch"],
      [{ field: "total", control: "switch" }, "total", "switch"],
      [{ field: "total", control: "text" }, "total", "text"],
      [{ field: "name", control: "select" }, "name", "select"],
    ];
    for (const [filter, field, control] of cases) {
      expect(refused(filter)).toEqual({
        code: "invalid_filter_control",
        params: { grid: "things", field, control },
      });
    }
  });

  test("a field key that is not one plain lowercase name a Postgres alias can hold is refused", () => {
    for (const key of [
      "Name",
      "first name",
      "order-id",
      "1st",
      "a".repeat(60),
    ]) {
      expect(
        validateGridDef({
          ...TEST_DEF,
          fields: [...TEST_DEF.fields, { key, label: key, type: "text" }],
        }),
      ).toEqual({
        code: "invalid_field_key",
        params: { grid: "things", field: key },
      });
    }
    expect(isFieldKey("a".repeat(59))).toBe(true);
    expect(isFieldKey("_order")).toBe(true);
  });

  test("search and total fields default to none, and an unknown total is dropped", () => {
    expect(listSearchFields(TEST_DEF)).toEqual(["name", "number"]);
    expect(listSearchFields({ ...TEST_DEF, searchFields: undefined })).toEqual(
      [],
    );
    expect(listSearchFields({ ...TEST_DEF, searchFields: ["status"] })).toEqual(
      ["status"],
    );
    expect(
      listTotalFields({
        ...TEST_DEF,
        totalFields: ["number", "missing", "total"],
      }),
    ).toEqual([getWideField("number"), getWideField("total")]);
    expect(listTotalFields({ ...TEST_DEF, totalFields: undefined })).toEqual(
      [],
    );
  });

  test("fixed values are options or a boolean", () => {
    expect(hasFixedValues(field({ type: "boolean" }))).toBe(true);
    expect(hasFixedValues(field({ options: [] }))).toBe(true);
    expect(hasFixedValues(field({ type: "enum" }))).toBe(false);
  });

  test("the default sort is its whole order, and the value cap has a default", () => {
    expect(isDefaultSort(TEST_DEF, TEST_DEF.defaultSort)).toBe(true);
    expect(
      isDefaultSort(TEST_DEF, [{ field: "created_at", direction: "asc" }]),
    ).toBe(false);
    expect(
      isDefaultSort(TEST_DEF, [
        ...TEST_DEF.defaultSort,
        { field: "total", direction: "desc" },
      ]),
    ).toBe(false);
    expect(resolveMaxValues(field({}))).toBe(DEFAULT_MAX_VALUES);
    expect(resolveMaxValues(field({ maxValues: 3 }))).toBe(3);
  });
});

describe("the row panel's sections", () => {
  test("without panel sections, every field shows in one unnamed section", () => {
    expect(listPanelSections(TEST_DEF)).toEqual([
      { label: null, fields: TEST_DEF.fields },
    ]);
  });

  test("panel sections pick and order the fields, each section with its label", () => {
    const [first, second] = TEST_DEF.fields;
    const def = {
      ...TEST_DEF,
      panel: [{ fields: [second.key] }, { label: "more", fields: [first.key] }],
    };
    expect(listPanelSections(def)).toEqual([
      { label: null, fields: [second] },
      { label: "more", fields: [first] },
    ]);
  });

  test("a panel key naming no field, or named twice, is refused", () => {
    const key = TEST_DEF.fields[0].key;
    const cases: [string[], string][] = [
      [["nope"], "nope"],
      [[key, key], key],
    ];
    for (const [fields, field] of cases) {
      const problem = validateGridDef({ ...TEST_DEF, panel: [{ fields }] });
      expect(problem).toEqual({
        code: "invalid_panel_field",
        params: { grid: "things", field },
      });
    }
  });

  test("a preset view whose query the def offers is accepted", () => {
    const views: PresetViewDef[] = [
      {
        id: "open",
        label: "Open",
        filters: [{ field: "status", op: "in", values: ["open"] }],
      },
      {
        id: "big",
        label: "Big",
        filters: [{ field: "total", op: "gte", value: "100" }],
        sort: [{ field: "total", direction: "desc" }],
        search: "abc",
      },
    ];
    expect(validateGridDef({ ...TEST_DEF, views })).toBeNull();
  });

  test("a preset view with a blank or repeated id, a blank label, or a query the def does not offer is refused as invalid_view", () => {
    const open: PresetViewDef = { id: "open", label: "Open" };
    const narrow: BaseGridDef = {
      ...TEST_DEF,
      filters: ["status"],
      sorts: ["created_at"],
      groups: [],
    };
    const cases: [BaseGridDef, PresetViewDef[], string][] = [
      [TEST_DEF, [{ id: " ", label: "Blank" }], "Blank"],
      [TEST_DEF, [open, { id: "open", label: "Again" }], "Again"],
      [TEST_DEF, [{ id: "x", label: "" }], "x"],
      [
        narrow,
        [
          {
            id: "region",
            label: "Region",
            filters: [{ field: "region", op: "in", values: ["north"] }],
          },
        ],
        "Region",
      ],
      [
        narrow,
        [
          {
            id: "sort",
            label: "By total",
            sort: [{ field: "total", direction: "asc" }],
          },
        ],
        "By total",
      ],
      [
        TEST_DEF,
        [
          {
            id: "bad",
            label: "Bad",
            filters: [{ field: "total", op: "gte", value: "lots" }],
          },
        ],
        "Bad",
      ],
      [
        TEST_DEF,
        [
          {
            id: "missing",
            label: "Missing",
            filters: [{ field: "missing", op: "eq", value: "1" }],
          },
        ],
        "Missing",
      ],
    ];
    cases.push([
      TEST_DEF,
      [
        {
          id: "twice",
          label: "Twice",
          filters: [{ field: "status", op: "in", values: ["open", "open"] }],
        },
      ],
      "Twice",
    ]);
    for (const [def, views, view] of cases) {
      expect(validateGridDef({ ...def, views })).toEqual({
        code: "invalid_view",
        params: { grid: "things", view },
      });
    }
  });
});
