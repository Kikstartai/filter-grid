import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  BUILT_IN_PERIODS,
  PERIOD_UNITS,
  listPeriods,
  resolvePeriodDays,
  type BuiltInPeriod,
  type Period,
  type RelativePeriod,
} from "./periods.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";
import { addDays } from "./time-zone.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function builtIn(key: BuiltInPeriod): Period {
  const [period] = listPeriods([key]);
  return period;
}

function days(period: Period, today: string, yearStart?: number): string[] {
  const { first, last } = resolvePeriodDays(period, today, yearStart);
  return [first, last];
}

function relative(
  unit: RelativePeriod["unit"],
  from: number,
  to: number,
  untilToday?: boolean,
): RelativePeriod {
  return { key: "p", unit, from, to, ...(untilToday ? { untilToday } : {}) };
}

describe("the built-in periods", () => {
  const today = "2026-12-08";

  test("are relative periods in one table, in their offered order", () => {
    expect(listPeriods().map((period) => period.key)).toEqual([
      ...BUILT_IN_PERIODS,
    ]);
    expect(builtIn("last-7-days")).toEqual({
      key: "last-7-days",
      unit: "day",
      from: -6,
      to: 0,
    });
  });

  test("each resolves to its run of days on a calendar year", () => {
    expect(days(builtIn("today"), today)).toEqual([today, today]);
    expect(days(builtIn("yesterday"), today)).toEqual([
      "2026-12-07",
      "2026-12-07",
    ]);
    expect(days(builtIn("last-7-days"), today)).toEqual(["2026-12-02", today]);
    expect(days(builtIn("last-30-days"), today)).toEqual(["2026-11-09", today]);
    expect(days(builtIn("this-month"), today)).toEqual([
      "2026-12-01",
      "2026-12-31",
    ]);
    expect(days(builtIn("last-month"), today)).toEqual([
      "2026-11-01",
      "2026-11-30",
    ]);
    expect(days(builtIn("this-year"), today)).toEqual([
      "2026-01-01",
      "2026-12-31",
    ]);
  });

  test("this year follows a year that starts in March", () => {
    expect(days(builtIn("this-year"), today, 3)).toEqual([
      "2026-03-01",
      "2027-02-28",
    ]);
    expect(days(builtIn("this-year"), "2028-02-15", 3)).toEqual([
      "2027-03-01",
      "2028-02-29",
    ]);
  });
});

describe("a relative period", () => {
  test("a week starts on Monday", () => {
    expect(days(relative("week", 0, 0), "2026-12-08")).toEqual([
      "2026-12-07",
      "2026-12-13",
    ]);
    expect(days(relative("week", -1, -1), "2026-12-07")).toEqual([
      "2026-11-30",
      "2026-12-06",
    ]);
    expect(days(relative("week", 0, 0), "2026-12-13")).toEqual([
      "2026-12-07",
      "2026-12-13",
    ]);
  });

  test("a quarter follows the year's start and crosses a year boundary", () => {
    expect(days(relative("quarter", 0, 0), "2026-12-08")).toEqual([
      "2026-10-01",
      "2026-12-31",
    ]);
    expect(days(relative("quarter", 0, 0), "2026-12-08", 3)).toEqual([
      "2026-12-01",
      "2027-02-28",
    ]);
    expect(days(relative("quarter", -1, -1), "2026-02-10")).toEqual([
      "2025-10-01",
      "2025-12-31",
    ]);
    expect(days(relative("quarter", -1, -1), "2026-02-10", 3)).toEqual([
      "2025-09-01",
      "2025-11-30",
    ]);
  });

  test("a month crosses into a leap February", () => {
    expect(days(relative("month", 0, 0), "2028-02-15")).toEqual([
      "2028-02-01",
      "2028-02-29",
    ]);
    expect(days(relative("month", -1, 1), "2028-02-29")).toEqual([
      "2028-01-01",
      "2028-03-31",
    ]);
  });

  test("a year counts back whole years, and until today ends at today", () => {
    expect(days(relative("year", -1, -1), "2026-12-08", 3)).toEqual([
      "2025-03-01",
      "2026-02-28",
    ]);
    expect(days(relative("year", 0, 0, true), "2026-12-08")).toEqual([
      "2026-01-01",
      "2026-12-08",
    ]);
    expect(days(relative("year", 0, 0, true), "2026-12-08", 3)).toEqual([
      "2026-03-01",
      "2026-12-08",
    ]);
  });

  test("a fixed period is its own two days", () => {
    expect(
      days(
        { key: "launch", first: "2026-04-01", last: "2026-06-30" },
        "2026-12-08",
      ),
    ).toEqual(["2026-04-01", "2026-06-30"]);
  });
});

const arbitraryDay = fc
  .date({
    min: new Date("1971-01-01T00:00:00Z"),
    max: new Date("2199-12-31T00:00:00Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

const arbitraryYearStart = fc.integer({ min: 1, max: 12 });

const arbitraryRelative = fc
  .record({
    unit: fc.constantFrom(...PERIOD_UNITS),
    a: fc.integer({ min: -40, max: 40 }),
    b: fc.integer({ min: -40, max: 40 }),
    untilToday: fc.boolean(),
  })
  .map(({ unit, a, b, untilToday }) => {
    const from = Math.min(a, b);
    const to = Math.max(a, b);
    return relative(
      unit,
      untilToday ? Math.min(from, 0) : from,
      to,
      untilToday,
    );
  });

function monthOf(day: string): number {
  return Number(day.slice(5, 7));
}

function isUnitStart(day: string, period: RelativePeriod, yearStart: number) {
  const into = (monthOf(day) - yearStart + 12) % 12;
  switch (period.unit) {
    case "day":
      return true;
    case "week":
      return new Date(`${day}T00:00:00Z`).getUTCDay() === 1;
    case "month":
      return day.endsWith("-01");
    case "quarter":
      return day.endsWith("-01") && into % 3 === 0;
    case "year":
      return day.endsWith("-01") && into === 0;
  }
}

describe("period properties", () => {
  test(
    "a period is an ordered run of whole days starting on a unit's first day",
    () => {
      fc.assert(
        fc.property(
          arbitraryRelative,
          arbitraryDay,
          arbitraryYearStart,
          (period, today, yearStart) => {
            const { first, last } = resolvePeriodDays(period, today, yearStart);
            expect(first).toMatch(DAY);
            expect(last).toMatch(DAY);
            expect(first <= last).toBe(true);
            expect(isUnitStart(first, period, yearStart)).toBe(true);
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "today is inside every period whose range holds the current unit, and until today ends at today",
    () => {
      fc.assert(
        fc.property(
          arbitraryRelative,
          arbitraryDay,
          arbitraryYearStart,
          (period, today, yearStart) => {
            const { first, last } = resolvePeriodDays(period, today, yearStart);
            if (period.untilToday) {
              expect(last).toBe(today);
            }
            if (period.from <= 0 && (period.to >= 0 || period.untilToday)) {
              expect(first <= today && today <= last).toBe(true);
            }
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "two neighbouring ranges meet with no gap or overlap",
    () => {
      fc.assert(
        fc.property(
          arbitraryRelative.filter((period) => !period.untilToday),
          fc.integer({ min: 0, max: 40 }),
          arbitraryDay,
          arbitraryYearStart,
          (period, extra, today, yearStart) => {
            const whole = resolvePeriodDays(
              { ...period, to: period.to + extra + 1 },
              today,
              yearStart,
            );
            const head = resolvePeriodDays(period, today, yearStart);
            const tail = resolvePeriodDays(
              { ...period, from: period.to + 1, to: period.to + extra + 1 },
              today,
              yearStart,
            );
            expect(head.first).toBe(whole.first);
            expect(tail.last).toBe(whole.last);
            expect(addDays(head.last, 1)).toBe(tail.first);
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a run of days or weeks spans exactly its units",
    () => {
      fc.assert(
        fc.property(
          arbitraryRelative.filter(
            (period) =>
              !period.untilToday &&
              (period.unit === "day" || period.unit === "week"),
          ),
          arbitraryDay,
          (period, today) => {
            const { first, last } = resolvePeriodDays(period, today);
            const span =
              (Date.parse(last) - Date.parse(first)) / 86_400_000 + 1;
            const size = period.unit === "week" ? 7 : 1;
            expect(span).toBe((period.to - period.from + 1) * size);
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});
