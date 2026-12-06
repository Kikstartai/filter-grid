import { describe, expect, test } from "bun:test";

import {
  addDecimal,
  ceilDecimal,
  compareDecimal,
  divideTruncated,
  floorDecimal,
  formatDecimal,
  halveDecimal,
  parseDecimal,
  roundSignificant,
  toDecimal,
  toDecimalNumber,
  ZERO,
  type Decimal,
} from "./decimal.ts";

function read(text: string): Decimal {
  const value = parseDecimal(text);
  if (!value) {
    throw new Error(text);
  }
  return value;
}

describe("decimals", () => {
  test("read plain, signed and exponent forms, and refuse what is no number", () => {
    expect(formatDecimal(read("1.50"))).toBe("1.5");
    expect(formatDecimal(read("-0.25"))).toBe("-0.25");
    expect(formatDecimal(read("1e-7"))).toBe("0.0000001");
    expect(formatDecimal(read("2.5E3"))).toBe("2500");
    expect(parseDecimal("abc")).toBeNull();
    expect(parseDecimal(".")).toBeNull();
  });

  test("sum exactly where a double would not", () => {
    const sum = [0.1, 0.2].reduce<Decimal>(
      (total, value) => addDecimal(total, toDecimal(value) as Decimal),
      ZERO,
    );
    expect(toDecimalNumber(sum)).toBe(0.3);
  });

  test("compare across scales", () => {
    expect(compareDecimal(read("1.10"), read("1.1"))).toBe(0);
    expect(compareDecimal(read("-2"), read("1.5"))).toBe(-1);
    expect(
      compareDecimal(
        read("123456789012345678.5"),
        read("123456789012345678.4"),
      ),
    ).toBe(1);
  });

  test("round to significant digits half away from zero, as Postgres's round does", () => {
    expect(
      formatDecimal(roundSignificant(read("1.0000000000000005"), 15)),
    ).toBe("1");
    expect(formatDecimal(roundSignificant(read("1.000000000000005"), 15))).toBe(
      "1.00000000000001",
    );
    expect(formatDecimal(roundSignificant(read("-2.5"), 1))).toBe("-3");
    expect(formatDecimal(roundSignificant(read("123456"), 2))).toBe("120000");
    expect(formatDecimal(roundSignificant(read("0.000123456"), 2))).toBe(
      "0.00012",
    );
  });

  test("halve, floor, ceil and divide exactly", () => {
    expect(formatDecimal(halveDecimal(addDecimal(read("1"), read("2"))))).toBe(
      "1.5",
    );
    expect(formatDecimal(floorDecimal(read("-1.5")))).toBe("-2");
    expect(formatDecimal(ceilDecimal(read("-1.5")))).toBe("-1");
    expect(formatDecimal(ceilDecimal(read("3")))).toBe("3");
    expect(formatDecimal(divideTruncated(2n, 3n, 20))).toBe(
      "0.66666666666666666666",
    );
  });
});
