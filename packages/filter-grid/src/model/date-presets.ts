import { addDays, addMonths } from "./time-zone.ts";

export const DATE_PRESETS = [
  "today",
  "yesterday",
  "last-7-days",
  "last-30-days",
  "this-month",
  "last-month",
  "this-year",
] as const;

export type DatePreset = (typeof DATE_PRESETS)[number];

// A preset is a run of whole calendar days, first to last, counted from the grid's today.
export interface DayRange {
  first: string;
  last: string;
}

export function isDatePreset(value: string): value is DatePreset {
  return DATE_PRESETS.some((preset) => preset === value);
}

export function toDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function resolvePresetDays(preset: DatePreset, today: string): DayRange {
  switch (preset) {
    case "today":
      return { first: today, last: today };
    case "yesterday": {
      const day = addDays(today, -1);
      return { first: day, last: day };
    }
    case "last-7-days":
      return { first: addDays(today, -6), last: today };
    case "last-30-days":
      return { first: addDays(today, -29), last: today };
    case "this-month": {
      const first = monthStart(today);
      return { first, last: addDays(addMonths(first, 1), -1) };
    }
    case "last-month": {
      const first = addMonths(monthStart(today), -1);
      return { first, last: addDays(monthStart(today), -1) };
    }
    case "this-year":
      return {
        first: `${today.slice(0, 4)}-01-01`,
        last: `${today.slice(0, 4)}-12-31`,
      };
  }
}
