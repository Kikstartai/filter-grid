import { describe, expect, test } from "bun:test";

import {
  formatInstant,
  isWallTime,
  parseInstant,
  readWallTime,
} from "./instant.ts";

describe("instants", () => {
  test("read an offset, Z or none (UTC) at microsecond precision", () => {
    expect(parseInstant("1970-01-01T00:00:01Z")).toBe(1_000_000n);
    expect(parseInstant("1970-01-01T02:00:00+02:00")).toBe(0n);
    expect(parseInstant("1970-01-01 00:00:00.000001")).toBe(1n);
    expect(parseInstant("1970-01-01T00:00:00.0000015Z")).toBe(2n);
    expect(parseInstant("1970-01-01T00:00:00.0000025Z")).toBe(2n);
    expect(parseInstant("1970-01-02")).toBe(86_400_000_000n);
  });

  test("tell two instants a microsecond apart, which milliseconds would not", () => {
    expect(parseInstant("2026-03-03T12:00:00.000001Z")).not.toBe(
      parseInstant("2026-03-03T12:00:00Z"),
    );
  });

  test("refuse a day or time that does not exist", () => {
    expect(parseInstant("2026-02-30T00:00:00Z")).toBeNull();
    expect(parseInstant("2026-03-03T24:00:00Z")).toBeNull();
    expect(parseInstant("soon")).toBeNull();
  });

  test("write UTC as RFC 3339 with Z, the fraction only when there is one", () => {
    expect(
      formatInstant(parseInstant("2026-03-02T23:30:00+02:00") as bigint),
    ).toBe("2026-03-02T21:30:00Z");
    expect(
      formatInstant(parseInstant("2026-03-02T21:30:00.250Z") as bigint),
    ).toBe("2026-03-02T21:30:00.25Z");
    expect(formatInstant(-1n)).toBe("1969-12-31T23:59:59.999999Z");
  });

  test("know a wall time, which has a time and no offset", () => {
    expect(isWallTime("2026-03-03T10:00")).toBe(true);
    expect(isWallTime("2026-03-03T10:00Z")).toBe(false);
    expect(isWallTime("2026-03-03")).toBe(false);
    expect(readWallTime("2026-03-03 10:00:30.5")).toEqual({
      day: "2026-03-03",
      time: "10:00:30.5",
    });
  });
});
