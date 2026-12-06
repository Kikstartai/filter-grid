import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  DATE_PRESETS,
  isDatePreset,
  resolvePresetDays,
  type DatePreset,
} from "./date-presets.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";
import {
  addDays,
  getZoneDay,
  resolveTimeZone,
  toZoneStart,
  toZoneTime,
} from "./time-zone.ts";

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

const arbitraryDay = fc
  .date({
    min: new Date("1971-01-01T00:00:00Z"),
    max: new Date("2199-12-31T00:00:00Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

function countDays(first: string, last: string): number {
  return (Date.parse(last) - Date.parse(first)) / 86_400_000 + 1;
}

describe("date preset properties", () => {
  test(
    "a preset is an ordered run of whole days, holding today when it includes it, the last n days spanning n",
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...DATE_PRESETS),
          arbitraryDay,
          (preset, today) => {
            const { first, last } = resolvePresetDays(preset, today);
            expect(first).toMatch(DAY);
            expect(last).toMatch(DAY);
            expect(first <= last).toBe(true);
            if (TODAY_PRESETS.includes(preset)) {
              expect(first <= today && today <= last).toBe(true);
            }
            const span = SPANS[preset];
            if (span !== undefined) {
              expect(countDays(first, last)).toBe(span);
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

  test(
    "a day starts at its own midnight in the zone, and the next one later",
    () => {
      const zones = fc.constantFrom(
        "UTC",
        "Africa/Johannesburg",
        "America/New_York",
        "America/Santiago",
        "Asia/Kolkata",
        "Pacific/Chatham",
      );
      fc.assert(
        fc.property(arbitraryDay, zones, (day, zone) => {
          const start = toZoneStart(day, zone);
          expect(getZoneDay(new Date(start), zone)).toBe(day);
          expect(getZoneDay(new Date(Date.parse(start) - 1000), zone)).not.toBe(
            day,
          );
          expect(
            Date.parse(toZoneStart(addDays(day, 1), zone)),
          ).toBeGreaterThan(Date.parse(start));
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("a date preset", () => {
  test("last month ends the day before this month starts", () => {
    const today = "2026-03-15";
    expect(resolvePresetDays("last-month", today)).toEqual({
      first: "2026-02-01",
      last: "2026-02-28",
    });
    expect(resolvePresetDays("this-month", today)).toEqual({
      first: "2026-03-01",
      last: "2026-03-31",
    });
    expect(resolvePresetDays("this-year", today)).toEqual({
      first: "2026-01-01",
      last: "2026-12-31",
    });
    expect(resolvePresetDays("last-month", "2026-01-10").first).toBe(
      "2025-12-01",
    );
  });
});

describe("the grid's time zone", () => {
  test("a day in Johannesburg starts at its midnight, two hours before UTC's", () => {
    expect(toZoneStart("2026-03-03", "Africa/Johannesburg")).toBe(
      "2026-03-03T00:00:00+02:00",
    );
    expect(
      getZoneDay(new Date("2026-03-02T22:30:00Z"), "Africa/Johannesburg"),
    ).toBe("2026-03-03");
  });

  test("a day that starts daylight saving lasts 23 hours, and its next day starts on the new offset", () => {
    expect(toZoneStart("2026-03-08", "America/New_York")).toBe(
      "2026-03-08T00:00:00-05:00",
    );
    expect(toZoneStart("2026-03-09", "America/New_York")).toBe(
      "2026-03-09T00:00:00-04:00",
    );
    const hours =
      (Date.parse(toZoneStart("2026-03-09", "America/New_York")) -
        Date.parse(toZoneStart("2026-03-08", "America/New_York"))) /
      3_600_000;
    expect(hours).toBe(23);
  });

  test("a wall time the clock skips takes the offset from before the change, as Postgres reads it", () => {
    expect(
      Date.parse(toZoneTime("2024-03-10", "02:30:00", "America/New_York")),
    ).toBe(Date.parse("2024-03-10T07:30:00Z"));
    expect(Date.parse(toZoneStart("2024-09-08", "America/Santiago"))).toBe(
      Date.parse("2024-09-08T04:00:00Z"),
    );
  });

  test("an unknown zone falls back to the viewer's", () => {
    expect(resolveTimeZone("Nowhere/Else")).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    expect(resolveTimeZone("Africa/Johannesburg")).toBe("Africa/Johannesburg");
  });
});
