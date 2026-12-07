import type { BaseFieldDef, GridValue } from "./grid-def.ts";

export const DEFAULT_LOCALE = "en";

// The grid's time zone is resolveTimeZone's answer, read once by the provider, so a cell, an edit and a filter all read a wall time in the same zone.
export interface ValueFormat {
  locale: string;
  currency?: string;
  timeZone: string;
}

const dateTimes = new Map<string, Intl.DateTimeFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();
const decimals = new Map<string, Intl.NumberFormat>();
export const DECIMAL_DIGITS = 9;
const integers = new Map<string, Intl.NumberFormat>();
const ungrouped = new Map<string, Intl.NumberFormat>();
const moneys = new Map<string, Intl.NumberFormat>();
const averages = new Map<string, Intl.NumberFormat>();
export const MONEY_DIGITS = 2;
const lists = new Map<string, Intl.ListFormat>();

export function cached<T>(
  cache: Map<string, T>,
  key: string,
  create: () => T,
): T {
  const existing = cache.get(key);
  if (existing) {
    return existing;
  }
  const created = create();
  cache.set(key, created);
  return created;
}

export function resolveCurrency(
  field: BaseFieldDef,
  currency?: string,
): string | undefined {
  return field.currency ?? currency;
}

export function isCurrencyCode(code: string): boolean {
  try {
    new Intl.NumberFormat(DEFAULT_LOCALE, {
      style: "currency",
      currency: code,
    });
    return true;
  } catch {
    return false;
  }
}

export function formatCount(count: number, locale = DEFAULT_LOCALE): string {
  return cached(integers, locale, () => new Intl.NumberFormat(locale)).format(
    count,
  );
}

function formatInteger(
  field: BaseFieldDef,
  value: number,
  locale: string,
): string {
  if (field.digitGrouping !== false) {
    return formatCount(value, locale);
  }
  return cached(
    ungrouped,
    locale,
    () => new Intl.NumberFormat(locale, { useGrouping: false }),
  ).format(value);
}

export function formatList(
  locale: string,
  items: string[],
  type: Intl.ListFormatType = "conjunction",
): string {
  return cached(
    lists,
    `${locale}|${type}`,
    () => new Intl.ListFormat(locale, { style: "long", type }),
  ).format(items);
}

export function moneyFormatOptions(
  currency: string | undefined,
): Intl.NumberFormatOptions {
  return currency
    ? { style: "currency", currency }
    : {
        minimumFractionDigits: MONEY_DIGITS,
        maximumFractionDigits: MONEY_DIGITS,
      };
}

export interface NumberEntry {
  step: number;
  format: Intl.NumberFormatOptions | undefined;
}

export function numberEntryOptions(
  field: BaseFieldDef,
  currency: string | undefined,
): NumberEntry {
  if (field.type === "money") {
    return { step: 10 ** -MONEY_DIGITS, format: moneyFormatOptions(currency) };
  }
  if (field.type === "decimal") {
    return {
      step: 10 ** -DECIMAL_DIGITS,
      format: { maximumFractionDigits: DECIMAL_DIGITS },
    };
  }
  return { step: 1, format: undefined };
}

export function formatMoney(
  cents: number,
  locale = DEFAULT_LOCALE,
  currency?: string,
): string {
  return cached(
    moneys,
    `${locale}|${currency ?? ""}`,
    () => new Intl.NumberFormat(locale, moneyFormatOptions(currency)),
  ).format(cents / 100);
}

function formatDateTime(date: Date, locale: string, timeZone: string): string {
  return cached(
    dateTimes,
    `${locale}|${timeZone}`,
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone,
      }),
  ).format(date);
}

function formatDate(date: Date, locale: string): string {
  return cached(
    dates,
    locale,
    () =>
      new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }),
  ).format(date);
}

function formatDecimal(value: number, locale: string): string {
  return cached(
    decimals,
    locale,
    () =>
      new Intl.NumberFormat(locale, { maximumFractionDigits: DECIMAL_DIGITS }),
  ).format(value);
}

function formatOption(field: BaseFieldDef, value: string): string {
  return (
    field.options?.find((option) => option.value === value)?.label ?? value
  );
}

export function formatSum(
  field: BaseFieldDef,
  sum: number,
  locale = DEFAULT_LOCALE,
  currency?: string,
): string {
  return field.type === "money"
    ? formatMoney(sum, locale, resolveCurrency(field, currency))
    : formatCount(sum, locale);
}

export function formatAverage(
  field: BaseFieldDef,
  average: number,
  locale = DEFAULT_LOCALE,
  currency?: string,
): string {
  if (field.type === "money") {
    return formatMoney(average, locale, resolveCurrency(field, currency));
  }
  return cached(
    averages,
    locale,
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
  ).format(average);
}

export function formatValue(
  field: BaseFieldDef,
  value: GridValue,
  { locale, currency, timeZone }: ValueFormat,
): string {
  if (value === null || value === "") {
    return "";
  }
  if (Array.isArray(value)) {
    return formatList(
      locale,
      value.map((item) => formatOption(field, item)),
      "unit",
    );
  }
  switch (field.type) {
    case "date": {
      const date = new Date(String(value));
      return Number.isNaN(date.getTime())
        ? String(value)
        : formatDate(date, locale);
    }
    case "decimal":
      return Number.isNaN(Number(value))
        ? String(value)
        : formatDecimal(Number(value), locale);
    case "datetime": {
      const date = new Date(String(value));
      return Number.isNaN(date.getTime())
        ? String(value)
        : formatDateTime(date, locale, timeZone);
    }
    case "money":
      return formatMoney(
        Number(value),
        locale,
        resolveCurrency(field, currency),
      );
    case "integer":
      return Number.isNaN(Number(value))
        ? String(value)
        : formatInteger(field, Number(value), locale);
    case "enum":
    case "array":
      return formatOption(field, String(value));
    case "id":
    case "text":
    case "boolean":
      return String(value);
  }
}

export function labelKey(field: string, value: string): string {
  return `${field}:${value}`;
}
