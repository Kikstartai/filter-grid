import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { compareCellValues, readCellValue } from "./cell-value.ts";
import type { BaseFieldDef, GridValue } from "./grid-def.ts";
import {
  arbitraryCell,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_DEF,
} from "./query.fixture.ts";
import { toWireRow, toWireValue } from "./wire-value.ts";

const field = (type: BaseFieldDef["type"]): BaseFieldDef => ({
  key: "k",
  label: "K",
  type,
});

const arbitraryFieldCell = fc
  .constantFrom(...WIDE_DEF.fields)
  .chain((wide) => fc.tuple(fc.constant(wide), arbitraryCell(wide)));

describe("the wire form of a value", () => {
  test("each source's answer for an instant reads as one UTC form with its microseconds", () => {
    const at = field("datetime");
    const expected = "2026-03-01T06:00:00.12345Z";
    expect(toWireValue(at, "2026-03-01T06:00:00.123450Z")).toBe(expected);
    expect(toWireValue(at, "2026-03-01T08:00:00.12345+02:00")).toBe(expected);
    expect(toWireValue(at, "2026-03-01 08:00:00.12345+02")).toBe(expected);
    expect(toWireValue(at, "2026-03-01T06:00:00Z")).toBe(
      "2026-03-01T06:00:00Z",
    );
  });

  test("a decimal is a double, so one past 15 significant digits rounds, as the SQL source's float8 does", () => {
    expect(toWireValue(field("decimal"), "12345678901234567.89")).toBe(
      12345678901234568,
    );
    expect(toWireValue(field("decimal"), "123456789012.345")).toBe(
      123456789012.345,
    );
  });

  test("a number, a day, an id and a boolean each have one form", () => {
    expect(toWireValue(field("decimal"), "0.10")).toBe(0.1);
    expect(toWireValue(field("money"), "1250")).toBe(1250);
    expect(toWireValue(field("integer"), 7)).toBe(7);
    expect(toWireValue(field("date"), "2026-03-01T00:00:00Z")).toBe(
      "2026-03-01",
    );
    expect(toWireValue(field("id"), "018F4B5E-AAAA")).toBe("018f4b5e-aaaa");
    expect(toWireValue(field("boolean"), "true")).toBe(true);
    expect(toWireValue(field("boolean"), false)).toBe(false);
    expect(toWireValue(field("array"), ["a", "b"])).toEqual(["a", "b"]);
  });

  test("a blank or a value that does not read as its type is blank, and empty text stays text", () => {
    expect(toWireValue(field("integer"), "")).toBeNull();
    expect(toWireValue(field("datetime"), "soon")).toBeNull();
    expect(toWireValue(field("text"), undefined)).toBeNull();
    expect(toWireValue(field("array"), "a")).toBeNull();
    expect(toWireValue(field("text"), "")).toBe("");
  });

  test("a row keeps the columns no field declares and gains none", () => {
    const def = { ...WIDE_DEF, fields: [field("decimal")] };
    expect(toWireRow(def, { k: "2.50", rank: "3" })).toEqual({
      k: 2.5,
      rank: "3",
    });
    expect(toWireRow(def, { rank: 1 })).toEqual({ rank: 1 });
  });

  test(
    "the wire form is canonical and compares as the value it came from",
    () => {
      fc.assert(
        fc.property(arbitraryFieldCell, ([wide, cell]) => {
          const wire = toWireValue(wide, cell);
          expect(toWireValue(wide, wire)).toEqual(wire);
          const before = readCellValue(wide, cell as GridValue);
          const after = readCellValue(wide, wire);
          if (before === null || after === null) {
            expect(after).toBe(before);
            return;
          }
          expect(compareCellValues(before, after)).toBe(0);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});
