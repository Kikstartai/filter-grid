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
  validateSearchFields,
  listTotalFields,
  resolveMaxValues,
  type BaseFieldDef,
} from "./grid-def.ts";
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
    expect(validateSearchFields(TEST_DEF)).toBeNull();
    expect(
      validateSearchFields({
        ...TEST_DEF,
        searchFields: ["name", "created_at"],
      }),
    ).toEqual({
      code: "invalid_search_field",
      params: { grid: "things", field: "created_at" },
    });
    expect(
      validateSearchFields({ ...TEST_DEF, searchFields: ["missing"] })?.params,
    ).toEqual({ grid: "things", field: "missing" });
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
