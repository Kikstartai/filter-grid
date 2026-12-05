import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { CONFORMANCE_DEF, toConformanceQuery } from "./conformance.ts";
import type { BaseGridDef } from "./grid-def.ts";
import {
  decodeCursor,
  encodeCursor,
  listOrderKeys,
  toNextCursor,
  validateRead,
} from "./paging.ts";

function query(partial: Parameters<typeof toConformanceQuery>[1] = {}) {
  return toConformanceQuery(CONFORMANCE_DEF, partial);
}

describe("listOrderKeys", () => {
  test("ends in the row key, in the first sort's direction", () => {
    const keys = listOrderKeys(
      CONFORMANCE_DEF,
      query({
        sort: [
          { field: "amount", direction: "desc" },
          { field: "name", direction: "asc" },
        ],
      }),
    );
    expect(keys.map((key) => [key.field.key, key.direction])).toEqual([
      ["amount", "desc"],
      ["name", "asc"],
      ["id", "desc"],
    ]);
  });

  test("with no sort the row key runs ascending", () => {
    const keys = listOrderKeys(CONFORMANCE_DEF, query({ sort: [] }));
    expect(keys.map((key) => [key.field.key, key.direction])).toEqual([
      ["id", "asc"],
    ]);
  });

  test("a row key the def does not declare is refused", () => {
    expect(() =>
      listOrderKeys({ ...CONFORMANCE_DEF, key: "missing" }, query()),
    ).toThrow("unknown_field");
  });
});

describe("the cursor codec", () => {
  test("round-trips any list of strings within the parts limit", () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ unit: "grapheme" }), {
          minLength: 1,
          maxLength: 8,
        }),
        (values) => {
          expect(decodeCursor(encodeCursor(values))).toEqual(values);
        },
      ),
    );
  });

  test("writes base64url without padding", () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { minLength: 1 }), (values) => {
        expect(encodeCursor(values)).toMatch(/^[A-Za-z0-9_-]*$/);
      }),
    );
  });

  test("refuses what it did not write", () => {
    expect(decodeCursor("nope")).toBeNull();
    expect(decodeCursor("%%%")).toBeNull();
    expect(decodeCursor(encodeCursor([]))).toBeNull();
    expect(decodeCursor(encodeCursor(Array(9).fill("a")))).toBeNull();
    expect(decodeCursor(btoa(JSON.stringify([1, 2])))).toBeNull();
    expect(decodeCursor(btoa(JSON.stringify({ a: "b" })))).toBeNull();
  });

  test("the next cursor is the last row's sort values, then its key", () => {
    const cursor = toNextCursor(
      CONFORMANCE_DEF,
      query({ sort: [{ field: "amount", direction: "desc" }] }),
      { id: 7, amount: 200 },
    );
    expect(decodeCursor(cursor)).toEqual(["200", "7"]);
  });

  test("a row without its sort value has no next cursor", () => {
    expect(() =>
      toNextCursor(
        CONFORMANCE_DEF,
        query({ sort: [{ field: "amount", direction: "desc" }] }),
        { id: 7, amount: null },
      ),
    ).toThrow("sort_value_missing field=amount");
  });
});

describe("validateRead", () => {
  test("a declared query has no problem", () => {
    expect(validateRead(CONFORMANCE_DEF, query({ search: "gift" }))).toBeNull();
  });

  test("an operator outside the field's type is refused", () => {
    expect(
      validateRead(
        CONFORMANCE_DEF,
        query({ filters: [{ field: "qty", op: "contains", value: "1" }] }),
      ),
    ).toEqual({ code: "invalid_op", params: { field: "qty", op: "contains" } });
  });

  test("a value the field cannot hold is refused", () => {
    expect(
      validateRead(
        CONFORMANCE_DEF,
        query({ filters: [{ field: "qty", op: "eq", value: "abc" }] }),
      )?.code,
    ).toBe("invalid_value");
  });

  test("a source's own refusal comes after the values and before the grid's shape", () => {
    const refuse = () => ({ code: "sort_not_indexed", params: { field: "x" } });
    expect(
      validateRead(
        { ...CONFORMANCE_DEF, searchFields: [] },
        query({ search: "gift" }),
        refuse,
      ),
    ).toEqual(refuse());
    expect(
      validateRead(
        CONFORMANCE_DEF,
        query({ filters: [{ field: "qty", op: "eq", value: "abc" }] }),
        refuse,
      )?.code,
    ).toBe("invalid_value");
  });

  test("a sort on a nullable column is refused", () => {
    const def: BaseGridDef = {
      ...CONFORMANCE_DEF,
      fields: CONFORMANCE_DEF.fields.map((field) =>
        field.key === "note" ? { ...field, sortable: true } : field,
      ),
    };
    expect(
      validateRead(def, query({ sort: [{ field: "note", direction: "asc" }] })),
    ).toEqual({ code: "sort_nullable", params: { field: "note" } });
  });

  test("a query the grid cannot express is refused", () => {
    expect(
      validateRead(
        { ...CONFORMANCE_DEF, searchFields: [] },
        query({ search: "gift" }),
      ),
    ).toEqual({ code: "invalid_query", params: {} });
  });
});
