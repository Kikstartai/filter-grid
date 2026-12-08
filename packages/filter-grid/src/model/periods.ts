import { addDays, addMonths } from "./time-zone.ts";

export const PERIOD_UNITS = [
  "day",
  "week",
  "month",
  "quarter",
  "year",
] as const;

export type PeriodUnit = (typeof PERIOD_UNITS)[number];

export const BUILT_IN_PERIODS = [
  "today",
  "yesterday",
  "last-7-days",
  "last-30-days",
  "this-month",
  "last-month",
  "this-year",
] as const;

export type BuiltInPeriod = (typeof BUILT_IN_PERIODS)[number];

// Whole units counted from the unit holding the grid's today, 0 being that unit; untilToday ends the range at today.
export interface RelativePeriod {
  key: string;
  unit: PeriodUnit;
  from: number;
  to: number;
  untilToday?: boolean;
}

export interface FixedPeriod {
  key: string;
  first: string;
  last: string;
}

export type Period = RelativePeriod | FixedPeriod;

export type PeriodDef = BuiltInPeriod | Period;

// A period is a run of whole calendar days, first to last.
export interface DayRange {
  first: string;
  last: string;
}

export const DEFAULT_YEAR_START = 1;

const BUILT_IN_SHAPES: Record<BuiltInPeriod, Omit<RelativePeriod, "key">> = {
  today: { unit: "day", from: 0, to: 0 },
  yesterday: { unit: "day", from: -1, to: -1 },
  "last-7-days": { unit: "day", from: -6, to: 0 },
  "last-30-days": { unit: "day", from: -29, to: 0 },
  "this-month": { unit: "month", from: 0, to: 0 },
  "last-month": { unit: "month", from: -1, to: -1 },
  "this-year": { unit: "year", from: 0, to: 0 },
};

// A period key is a URL value and a message key, so it is lowercase words joined by hyphens.
export const PERIOD_KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isPeriodKey(value: string): boolean {
  return value.length <= 60 && PERIOD_KEY.test(value);
}

export function isBuiltInPeriod(value: string): value is BuiltInPeriod {
  return BUILT_IN_PERIODS.some((key) => key === value);
}

export function isPeriodUnit(value: unknown): value is PeriodUnit {
  return PERIOD_UNITS.some((unit) => unit === value);
}

export function isFixedPeriod(period: Period): period is FixedPeriod {
  return "first" in period;
}

export function getPeriodKey(entry: PeriodDef): string {
  return typeof entry === "string" ? entry : entry.key;
}

export function toPeriod(entry: PeriodDef): Period | null {
  if (typeof entry !== "string") {
    return entry;
  }
  return isBuiltInPeriod(entry)
    ? { key: entry, ...BUILT_IN_SHAPES[entry] }
    : null;
}

export function listPeriods(entries?: PeriodDef[]): Period[] {
  return (entries ?? BUILT_IN_PERIODS).flatMap(
    (entry) => toPeriod(entry) ?? [],
  );
}

function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

// An ISO week starts on Monday.
function weekStart(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

function monthsIntoYear(day: string, yearStart: number): number {
  return (Number(day.slice(5, 7)) - yearStart + 12) % 12;
}

function unitStart(day: string, unit: PeriodUnit, yearStart: number): string {
  switch (unit) {
    case "day":
      return day;
    case "week":
      return weekStart(day);
    case "month":
      return monthStart(day);
    case "quarter":
      return addMonths(monthStart(day), -(monthsIntoYear(day, yearStart) % 3));
    case "year":
      return addMonths(monthStart(day), -monthsIntoYear(day, yearStart));
  }
}

function shiftUnits(start: string, unit: PeriodUnit, count: number): string {
  switch (unit) {
    case "day":
      return addDays(start, count);
    case "week":
      return addDays(start, count * 7);
    case "month":
      return addMonths(start, count);
    case "quarter":
      return addMonths(start, count * 3);
    case "year":
      return addMonths(start, count * 12);
  }
}

export function resolvePeriodDays(
  period: Period,
  today: string,
  yearStart = DEFAULT_YEAR_START,
): DayRange {
  if (isFixedPeriod(period)) {
    return { first: period.first, last: period.last };
  }
  const start = unitStart(today, period.unit, yearStart);
  const first = shiftUnits(start, period.unit, period.from);
  const last = period.untilToday
    ? today
    : addDays(shiftUnits(start, period.unit, period.to + 1), -1);
  return { first, last };
}
