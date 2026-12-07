import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import type { BaseFieldDef } from "./grid-def.ts";
import {
  formatCount,
  formatList,
  formatMoney,
  formatAverage,
  formatSum,
  formatValue,
  isCurrencyCode,
  labelKey,
  moneyFormatOptions,
  numberEntryOptions,
  resolveCurrency,
  type ValueFormat,
} from "./format.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";

// A field key is an identifier from a def, so it never holds the separator; a key that did could collide with another field's value.
const arbitraryFieldKey = fc.stringMatching(/^[a-z_][a-z0-9_]{0,11}$/);

describe("format properties", () => {
  test(
    "two different fields and values never share a label key",
    () => {
      fc.assert(
        fc.property(
          arbitraryFieldKey,
          fc.string(),
          arbitraryFieldKey,
          fc.string(),
          (field, value, otherField, otherValue) => {
            const same = field === otherField && value === otherValue;
            expect(
              labelKey(field, value) === labelKey(otherField, otherValue),
            ).toBe(same);
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "every currency the runtime lists is a currency code, and nothing but three letters is",
    () => {
      const listed = fc.constantFrom(...Intl.supportedValuesOf("currency"));
      const raw = fc.string({ maxLength: 5 });
      fc.assert(
        fc.property(listed, raw, (code, other) => {
          expect(isCurrencyCode(code)).toBe(true);
          if (!/^[A-Za-z]{3}$/.test(other)) {
            expect(isCurrencyCode(other)).toBe(false);
          }
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("lists, codes and money options", () => {
  test("a list follows the locale's words for and and or", () => {
    expect(formatList("en", ["a", "b", "c"])).toBe("a, b, and c");
    expect(formatList("en", ["a", "b"], "disjunction")).toBe("a or b");
    expect(formatList("de", ["a", "b"])).toBe("a und b");
  });

  test("any well-formed three-letter code passes, listed or not", () => {
    expect(isCurrencyCode("usd")).toBe(true);
    expect(isCurrencyCode("XYZ")).toBe(true);
    expect(isCurrencyCode("US")).toBe(false);
  });

  test("money is a currency when there is one, else two fraction digits", () => {
    expect(moneyFormatOptions("EUR")).toEqual({
      style: "currency",
      currency: "EUR",
    });
    expect(moneyFormatOptions(undefined)).toEqual({
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  });

  test("a number entry steps by the smallest unit its type shows", () => {
    expect(numberEntryOptions(UNITS, undefined)).toEqual({
      step: 1,
      format: undefined,
    });
    expect(numberEntryOptions(FEE, "EUR")).toEqual({
      step: 0.01,
      format: { style: "currency", currency: "EUR" },
    });
    expect(numberEntryOptions(RATE, undefined)).toEqual({
      step: 1e-9,
      format: { maximumFractionDigits: 9 },
    });
  });
});

const PRICE: BaseFieldDef = { key: "price", label: "Price", type: "money" };
const FEE: BaseFieldDef = { ...PRICE, key: "fee", currency: "EUR" };
const UNITS: BaseFieldDef = { key: "units", label: "Units", type: "integer" };
const TAGS: BaseFieldDef = { key: "tags", label: "Tags", type: "array" };
const RATE: BaseFieldDef = { key: "rate", label: "Rate", type: "decimal" };
const PLACED: BaseFieldDef = { key: "at", label: "At", type: "datetime" };
const DUE: BaseFieldDef = { key: "due", label: "Due", type: "date" };

function view(locale = "en", currency?: string, timeZone = "UTC"): ValueFormat {
  return { locale, currency, timeZone };
}

describe("formatting", () => {
  test("a field's currency wins over the host's, and neither is assumed", () => {
    expect(resolveCurrency(FEE, "USD")).toBe("EUR");
    expect(resolveCurrency(PRICE, "USD")).toBe("USD");
    expect(resolveCurrency(PRICE)).toBeUndefined();
  });

  test("money with no currency is a plain number with two fraction digits", () => {
    expect(formatValue(PRICE, 123400, view())).toBe("1,234.00");
    expect(formatValue(PRICE, 123456, view("de-DE"))).toBe("1.234,56");
    expect(formatSum(PRICE, 5, "en")).toBe("0.05");
    expect(formatMoney(123456)).toBe("1,234.56");
  });

  test("the locale is an argument and the currency is the field's or the host's", () => {
    expect(formatValue(PRICE, 123456, view("en", "USD"))).toBe("$1,234.56");
    expect(formatValue(FEE, 123456, view("en", "USD"))).toBe("€1,234.56");
    expect(formatValue(FEE, 123456, view("de-DE"))).toBe("1.234,56\u00a0€");
    expect(formatMoney(123456, "en-ZA", "ZAR")).toContain("234");
  });

  test("a sum is money in the field's currency, or a grouped number", () => {
    expect(formatSum(FEE, 123456, "de-DE")).toBe("1.234,56\u00a0€");
    expect(formatSum(UNITS, 1234567, "de-DE")).toBe("1.234.567");
    expect(formatValue(UNITS, 1234567, view("de-DE"))).toBe("1.234.567");
    expect(formatCount(1234567)).toBe("1,234,567");
  });

  test("an average is money in the field's currency, or a number to two places", () => {
    expect(formatAverage(FEE, 123456.4, "de-DE")).toBe("1.234,56 €");
    expect(formatAverage(UNITS, 2.3456, "en")).toBe("2.35");
    expect(formatAverage(UNITS, 1234567, "de-DE")).toBe("1.234.567");
  });

  test("an integer and a list follow the locale's digits and separators", () => {
    expect(formatValue(UNITS, 137, view("ar-EG"))).toBe("١٣٧");
    expect(formatValue(TAGS, ["a", "b"], view())).toBe("a, b");
    expect(formatValue(TAGS, ["a", "b", "c"], view("ar-EG"))).toBe("a، وb، وc");
  });

  test("an integer that names a row keeps its digits but drops the grouping", () => {
    const ORDER: BaseFieldDef = { ...UNITS, digitGrouping: false };
    expect(formatValue(ORDER, 569801, view("en-ZA"))).toBe("569801");
    expect(formatValue(ORDER, 5698, view("ar-EG"))).toBe("٥٦٩٨");
    expect(formatValue(UNITS, 569801, view("en-US"))).toBe("569,801");
  });

  test("an instant shows the wall time of the grid's zone, and a date has no zone", () => {
    const at = "2026-03-10T22:30:00Z";
    expect(formatValue(PLACED, at, view())).toBe("Mar 10, 2026, 10:30 PM");
    expect(formatValue(PLACED, at, view("en", undefined, "Asia/Tokyo"))).toBe(
      "Mar 11, 2026, 7:30 AM",
    );
    expect(
      formatValue(DUE, "2026-03-10", view("en", undefined, "Asia/Tokyo")),
    ).toBe("Mar 10, 2026");
  });
});
