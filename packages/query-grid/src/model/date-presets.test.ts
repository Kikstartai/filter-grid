import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  DATE_PRESETS,
  isDatePreset,
  resolveDatePreset,
  resolveDayPreset,
  type DatePreset,
} from "./date-presets.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";

const TODAY_PRESETS: DatePreset[] = [
  "today",
  "last-7-days",
  "last-30-days",
  "this-month",
  "this-year",
];

const SPANS: Partial<Record<DatePreset, number>> = {
  today: 1,
  yesterday: 1,
  "last-7-days": 7,
  "last-30-days": 30,
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const arbitraryNow = fc.date({
  min: new Date("1971-01-01T00:00:00Z"),
  max: new Date("2199-12-31T00:00:00Z"),
  noInvalidDate: true,
});

function toLocalDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function countDays(min: string, max: string): number {
  return (Date.parse(max) - Date.parse(min)) / 86_400_000 + 1;
}

describe("date preset properties", () => {
  test(
    "a preset's bounds are ordered, and hold now when it includes today",
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...DATE_PRESETS),
          arbitraryNow,
          (preset, now) => {
            const { min, max } = resolveDatePreset(preset, now);
            expect(Date.parse(min)).toBeLessThanOrEqual(Date.parse(max));
            if (TODAY_PRESETS.includes(preset)) {
              expect(Date.parse(min)).toBeLessThanOrEqual(now.getTime());
              expect(now.getTime()).toBeLessThanOrEqual(Date.parse(max));
            }
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a preset of days is the local days its instants fall on, and the last n days span n of them",
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...DATE_PRESETS),
          arbitraryNow,
          (preset, now) => {
            const instants = resolveDatePreset(preset, now);
            const days = resolveDayPreset(preset, now);
            expect(days.min).toMatch(DAY);
            expect(days.max).toMatch(DAY);
            expect(days.min).toBe(toLocalDay(new Date(instants.min)));
            expect(days.max).toBe(toLocalDay(new Date(instants.max)));
            const span = SPANS[preset];
            if (span !== undefined) {
              expect(countDays(days.min, days.max)).toBe(span);
            }
            if (TODAY_PRESETS.includes(preset)) {
              const today = toLocalDay(now);
              expect(days.min <= today && today <= days.max).toBe(true);
            }
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a string is a preset exactly when it is one of the presets",
    () => {
      const raw = fc.oneof(
        fc.constantFrom(...DATE_PRESETS),
        fc.string({ maxLength: 14 }),
        fc.constantFrom(...DATE_PRESETS).map((preset) => preset.toUpperCase()),
        fc.constantFrom(...DATE_PRESETS).map((preset) => ` ${preset}`),
      );
      fc.assert(
        fc.property(raw, (value) => {
          expect(isDatePreset(value)).toBe(
            (DATE_PRESETS as readonly string[]).includes(value),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("a date preset", () => {
  test("last month ends the day before this month starts", () => {
    const now = new Date(2026, 2, 15, 12);
    expect(resolveDayPreset("last-month", now)).toEqual({
      min: "2026-02-01",
      max: "2026-02-28",
    });
    expect(resolveDayPreset("this-month", now)).toEqual({
      min: "2026-03-01",
      max: "2026-03-31",
    });
    expect(resolveDayPreset("this-year", now)).toEqual({
      min: "2026-01-01",
      max: "2026-12-31",
    });
  });

  test("an instant bound carries microseconds up to the last one of the day", () => {
    const { max } = resolveDatePreset("today", new Date(2026, 2, 15, 12));
    expect(max.endsWith(".999999Z")).toBe(true);
  });
});
