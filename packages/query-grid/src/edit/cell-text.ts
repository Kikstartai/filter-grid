import { isIsoDay } from "../model/cell-validate.ts";
import { DEFAULT_LOCALE, resolveCurrency } from "../model/format.ts";
import type { BaseFieldDef, GridValue } from "../model/grid-def.ts";
import type { Problem } from "../model/problems.ts";

export const MONEY_DECIMALS = 2;
export const DECIMAL_DECIMALS = 9;

export interface CellTextOptions {
  locale?: string;
  currency?: string;
  parseDate?: (text: string, locale: string) => string | null;
  formatDate?: (day: string, locale: string) => string;
}

export interface CellParsed {
  ok: true;
  value: GridValue;
}

export interface CellUnparsed extends Problem {
  ok: false;
}

export type CellParseResult = CellParsed | CellUnparsed;

interface NumberMarks {
  decimal: string;
  group: string;
}

const marks = new Map<string, NumberMarks>();
const symbols = new Map<string, string[]>();
const SPACES = /[\s  ]/g;
const DIGITS = /^\d+$/;
const TRUE_WORDS = ["yes", "true", "1", "✓"];
const FALSE_WORDS = ["no", "false", "0", "x"];
const LOCAL_MINUTE =
  /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

function readMarks(locale: string): NumberMarks {
  const known = marks.get(locale);
  if (known) {
    return known;
  }
  const parts = new Intl.NumberFormat(locale, {
    useGrouping: true,
  }).formatToParts(1234567.5);
  const read: NumberMarks = {
    decimal: parts.find((part) => part.type === "decimal")?.value ?? ".",
    group: parts.find((part) => part.type === "group")?.value ?? ",",
  };
  marks.set(locale, read);
  return read;
}

function listCurrencyMarks(locale: string, currency: string): string[] {
  const key = `${locale}|${currency}`;
  const known = symbols.get(key);
  if (known) {
    return known;
  }
  const read = (display: "symbol" | "narrowSymbol" | "code") =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: display,
    })
      .formatToParts(1)
      .find((part) => part.type === "currency")?.value ?? "";
  const found = [
    ...new Set([read("symbol"), read("narrowSymbol"), read("code"), currency]),
  ]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  symbols.set(key, found);
  return found;
}

function fail(
  code: string,
  field: BaseFieldDef,
  params: Record<string, string | number> = {},
): CellUnparsed {
  return { ok: false, code, params: { field: field.key, ...params } };
}

function pass(value: GridValue): CellParsed {
  return { ok: true, value };
}

function stripCurrency(text: string, locale: string, currency?: string) {
  if (!currency) {
    return text;
  }
  const lower = text.toLowerCase();
  const mark = listCurrencyMarks(locale, currency).find((symbol) =>
    lower.startsWith(symbol.toLowerCase()),
  );
  return mark ? text.slice(mark.length) : text;
}

interface Digits {
  negative: boolean;
  whole: string;
  fraction: string;
}

// A group mark counts only before a full group of digits, so a misplaced one is refused, never read as another number; a dot is the decimal mark wherever the locale does not group with it.
function readDigits(raw: string, locale: string): Digits | null {
  const { decimal, group } = readMarks(locale);
  let text = raw.replace(SPACES, "");
  const bracketed = text.startsWith("(") && text.endsWith(")");
  if (bracketed) {
    text = text.slice(1, -1);
  }
  const signed = text.startsWith("-") || text.startsWith("−");
  if (signed) {
    text = text.slice(1);
  }
  const point = decimal !== "." && group !== "." ? /[.]/g : null;
  const unified = point ? text.replace(point, decimal) : text;
  const pieces = unified.split(decimal);
  if (pieces.length > 2) {
    return null;
  }
  const [grouped, fraction = ""] = pieces;
  const chunks =
    group.replace(SPACES, "") === "" ? [grouped] : grouped.split(group);
  const groupedWell = chunks.every(
    (chunk, at) =>
      at === 0 ||
      chunk.length === 3 ||
      (chunk.length === 2 && at < chunks.length - 1),
  );
  const whole = chunks.join("");
  const valid =
    groupedWell &&
    (chunks.length === 1 || chunks[0] !== "") &&
    (whole !== "" || fraction !== "") &&
    (whole === "" || DIGITS.test(whole)) &&
    (fraction === "" || DIGITS.test(fraction));
  if (!valid) {
    return null;
  }
  return {
    negative: bracketed !== signed,
    whole: whole.replace(/^0+(?=\d)/, "") || "0",
    fraction: fraction.replace(/0+$/, ""),
  };
}

function toNumber(digits: Digits, scale: number): number {
  const fraction = digits.fraction.padEnd(scale, "0");
  const magnitude = Number(`${digits.whole}${fraction}`);
  return digits.negative && magnitude !== 0 ? -magnitude : magnitude;
}

function parseNumber(
  field: BaseFieldDef,
  text: string,
  locale: string,
  currency?: string,
): CellParseResult {
  const digits = readDigits(
    field.type === "money" ? stripCurrency(text, locale, currency) : text,
    locale,
  );
  if (!digits) {
    return fail("not_a_number", field);
  }
  if (field.type === "integer") {
    if (digits.fraction !== "") {
      return fail("not_a_whole_number", field);
    }
    const value = toNumber(digits, 0);
    return Number.isSafeInteger(value)
      ? pass(value)
      : fail("not_a_number", field);
  }
  if (field.type === "money") {
    if (digits.fraction.length > MONEY_DECIMALS) {
      return fail("too_many_decimals", field, { max: MONEY_DECIMALS });
    }
    const cents = toNumber(digits, MONEY_DECIMALS);
    return Number.isSafeInteger(cents)
      ? pass(cents)
      : fail("not_a_number", field);
  }
  if (digits.fraction.length > DECIMAL_DECIMALS) {
    return fail("too_many_decimals", field, { max: DECIMAL_DECIMALS });
  }
  const value = Number(
    `${digits.negative ? "-" : ""}${digits.whole}.${digits.fraction || "0"}`,
  );
  return Number.isFinite(value)
    ? pass(value === 0 ? 0 : value)
    : fail("not_a_number", field);
}

function findOption(field: BaseFieldDef, text: string): string | null {
  const needle = text.trim().toLowerCase();
  const options = field.options ?? [];
  const found =
    options.find((option) => option.value.toLowerCase() === needle) ??
    options.find((option) => option.label.trim().toLowerCase() === needle);
  return found?.value ?? null;
}

function parseOption(field: BaseFieldDef, text: string): CellParseResult {
  if (!field.options) {
    return pass(text.trim());
  }
  const value = findOption(field, text);
  return value === null ? fail("not_an_option", field) : pass(value);
}

function parseList(field: BaseFieldDef, text: string): CellParseResult {
  const values: string[] = [];
  for (const piece of text.split(/[,\n]/)) {
    if (piece.trim() === "") {
      continue;
    }
    const parsed = parseOption(field, piece);
    if (!parsed.ok) {
      return parsed;
    }
    const value = String(parsed.value);
    if (!values.includes(value)) {
      values.push(value);
    }
  }
  return pass(values);
}

function parseBoolean(field: BaseFieldDef, text: string): CellParseResult {
  const word = text.trim().toLowerCase();
  if (TRUE_WORDS.includes(word)) {
    return pass(true);
  }
  return FALSE_WORDS.includes(word) ? pass(false) : fail("not_yes_no", field);
}

function parseDay(
  field: BaseFieldDef,
  text: string,
  locale: string,
  options: CellTextOptions,
): CellParseResult {
  const trimmed = text.trim();
  if (isIsoDay(trimmed)) {
    return pass(trimmed);
  }
  const read = options.parseDate?.(trimmed, locale) ?? null;
  return read !== null && isIsoDay(read)
    ? pass(read)
    : fail("not_a_date", field);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function parseMinute(field: BaseFieldDef, text: string): CellParseResult {
  const match = LOCAL_MINUTE.exec(text.trim());
  if (!match || !isIsoDay(match[1])) {
    return fail("not_a_date", field);
  }
  const [year, month, day] = match[1].split("-").map(Number);
  const [hour, minute] = [Number(match[2]), Number(match[3])];
  if (hour > 23 || minute > 59) {
    return fail("not_a_date", field);
  }
  const date = new Date(year, month - 1, day, hour, minute);
  return Number.isNaN(date.getTime())
    ? fail("not_a_date", field)
    : pass(date.toISOString());
}

function formatMinute(value: GridValue): string {
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatScaled(value: number, scale: number, decimal: string): string {
  const magnitude = String(Math.abs(Math.round(value))).padStart(
    scale + 1,
    "0",
  );
  const whole = magnitude.slice(0, magnitude.length - scale);
  const sign = value < 0 ? "-" : "";
  return `${sign}${whole}${decimal}${magnitude.slice(-scale)}`;
}

function formatDecimal(value: number, decimal: string): string {
  const fixed = value.toFixed(DECIMAL_DECIMALS).replace(/\.?0+$/, "");
  return fixed.replace(".", decimal);
}

function formatOption(field: BaseFieldDef, value: string): string {
  return (
    field.options?.find((option) => option.value === value)?.label ?? value
  );
}

// Empty text clears a cell: null where the field may be empty, and otherwise the type's empty value, which the check then refuses as required.
function parseEmpty(field: BaseFieldDef): CellParsed {
  if (field.type === "array") {
    return pass([]);
  }
  return pass(field.nullable === true || field.type !== "text" ? null : "");
}

export function parseCellText(
  field: BaseFieldDef,
  text: string,
  options: CellTextOptions = {},
): CellParseResult {
  const locale = options.locale ?? DEFAULT_LOCALE;
  if (text.trim() === "" && (field.type !== "text" || text === "")) {
    return parseEmpty(field);
  }
  switch (field.type) {
    case "text":
    case "id":
      return pass(text);
    case "enum":
      return parseOption(field, text);
    case "array":
      return parseList(field, text);
    case "integer":
    case "decimal":
    case "money":
      return parseNumber(
        field,
        text,
        locale,
        resolveCurrency(field, options.currency),
      );
    case "boolean":
      return parseBoolean(field, text);
    case "date":
      return parseDay(field, text, locale, options);
    case "datetime":
      return parseMinute(field, text);
  }
}

// The text a cell shows while it is edited: the value raw, with no thousands separators and no currency symbol.
export function formatCellText(
  field: BaseFieldDef,
  value: GridValue,
  options: CellTextOptions = {},
): string {
  const locale = options.locale ?? DEFAULT_LOCALE;
  if (value === null || value === "") {
    return "";
  }
  if (Array.isArray(value)) {
    return value.map((item) => formatOption(field, item)).join(", ");
  }
  switch (field.type) {
    case "integer":
      return String(value);
    case "money":
      return formatScaled(
        Number(value),
        MONEY_DECIMALS,
        readMarks(locale).decimal,
      );
    case "decimal":
      return formatDecimal(Number(value), readMarks(locale).decimal);
    case "enum":
      return formatOption(field, String(value));
    case "date":
      return (
        options.formatDate?.(String(value).slice(0, 10), locale) ??
        String(value).slice(0, 10)
      );
    case "datetime":
      return formatMinute(value);
    case "boolean":
    case "text":
    case "id":
    case "array":
      return String(value);
  }
}
