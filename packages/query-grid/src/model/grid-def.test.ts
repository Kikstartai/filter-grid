import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { TEST_DEF } from "./grid-def.fixture.ts";
import {
  DEFAULT_MAX_VALUES,
  FIELD_TYPES,
  getLaneField,
  isAllOperationsAllowed,
  listFacetFields,
  getFieldLabel,
  hasFixedValues,
  isDateType,
  isDefaultSort,
  isNumberType,
  isRangeType,
  isSortIndex,
  listArrayIndexed,
  listSearchFields,
  listSortIndexes,
  listTextIndexed,
  listTotalFields,
  resolveMaxValues,
  type BaseFieldDef,
  type IndexDef,
} from "./grid-def.ts";
import {
  arbitraryIndexes,
  FC_PARAMS,
  FC_TIMEOUT,
  getWideField,
} from "./query.fixture.ts";

describe("grid def properties", () => {
  test(
    "every index is exactly one of a sort, a text or an array index",
    () => {
      fc.assert(
        fc.property(arbitraryIndexes, (indexes) => {
          const sorts = listSortIndexes(indexes);
          expect(
            sorts.length +
              listTextIndexed(indexes).length +
              listArrayIndexed(indexes).length,
          ).toBe(indexes.length);
          for (const index of indexes) {
            expect(isSortIndex(index)).toBe("sort" in index);
          }
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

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

  test("every operation is allowed unless the def turns it off", () => {
    expect(isAllOperationsAllowed(TEST_DEF)).toBe(true);
    expect(
      isAllOperationsAllowed({ ...TEST_DEF, allowAllOperations: true }),
    ).toBe(true);
    expect(
      isAllOperationsAllowed({ ...TEST_DEF, allowAllOperations: false }),
    ).toBe(false);
  });

  test("search and total fields default to none, and an unknown total is dropped", () => {
    expect(listSearchFields(TEST_DEF)).toEqual(["name", "number"]);
    expect(listSearchFields({ ...TEST_DEF, searchFields: undefined })).toEqual(
      [],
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

  test("the text and array indexed fields are listed in order", () => {
    const indexes: IndexDef[] = [
      { text: "name" },
      { filter: [], sort: ["total"] },
      { array: "tags" },
      { text: "note" },
    ];
    expect(listTextIndexed(indexes)).toEqual(["name", "note"]);
    expect(listArrayIndexed(indexes)).toEqual(["tags"]);
  });
});
