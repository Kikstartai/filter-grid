"use client";

import { createContext, use, type ReactNode } from "react";

import {
  DEFAULT_LOCALE,
  formatCount,
  formatValue,
  resolveFilterType,
  resolveTimeZone,
  type BaseFieldDef,
  type FilterOp,
  type GridValue,
  type Problem,
  type ValueFormat,
} from "@kikstart/filter-grid";
import {
  formatMessage,
  formatProblem,
  type Format,
  type MessageKey,
  type PartialMessages,
} from "@kikstart/filter-grid/messages";

export { formatList } from "@kikstart/filter-grid";
export type {
  Format,
  MessageKey,
  MessageParams,
  Messages,
  PartialMessages,
} from "@kikstart/filter-grid/messages";

interface FormatContextValue extends ValueFormat {
  messages: readonly PartialMessages[];
}

const FormatContext = createContext<FormatContextValue>({
  messages: [],
  locale: DEFAULT_LOCALE,
  currency: undefined,
  timeZone: resolveTimeZone(),
});

export interface FormatProviderProps {
  messages?: PartialMessages;
  locale?: string;
  currency?: string;
  timeZone?: string;
  children: ReactNode;
}

export function FormatProvider({
  messages,
  locale,
  currency,
  timeZone,
  children,
}: FormatProviderProps) {
  const outer = use(FormatContext);
  return (
    <FormatContext
      value={{
        messages: messages ? [messages, ...outer.messages] : outer.messages,
        locale: locale ?? outer.locale,
        currency: currency ?? outer.currency,
        timeZone: timeZone ? resolveTimeZone(timeZone) : outer.timeZone,
      }}
    >
      {children}
    </FormatContext>
  );
}

export function useFormat(): Format {
  const { messages, locale } = use(FormatContext);
  return (key, params) => formatMessage(messages, locale, key, params);
}

export function useFormatProblem(): (problem: Problem) => string {
  const { messages, locale } = use(FormatContext);
  return (problem) => formatProblem(messages, locale, problem);
}

export function useLocale(): string {
  return use(FormatContext).locale;
}

export function useCurrency(): string | undefined {
  return use(FormatContext).currency;
}

export function useValueFormat(): ValueFormat {
  const { locale, currency, timeZone } = use(FormatContext);
  return { locale, currency, timeZone };
}

export function formatOpLabel(
  format: Format,
  field: BaseFieldDef,
  op: FilterOp,
): string {
  const key = `ops.${resolveFilterType(field)}.${op}` as MessageKey;
  const label = format(key);
  return label === key ? op : label;
}

export function formatBoolean(format: Format, value: GridValue): string {
  return format(
    value === true || value === "true" ? "boolean-true" : "boolean-false",
  );
}

export function formatCell(
  format: Format,
  field: BaseFieldDef,
  value: GridValue,
  view: ValueFormat,
): string {
  if (field.type === "boolean" && value !== null) {
    return formatBoolean(format, value);
  }
  return formatValue(field, value, view);
}

export function formatRows(
  format: Format,
  count: number,
  capped = false,
): string {
  return format(capped ? "rows-capped" : "rows", { count });
}

export function formatCappedCount(
  format: Format,
  count: number,
  locale: string,
  capped: boolean,
): string {
  return capped
    ? format("count-capped", { count })
    : formatCount(count, locale);
}

export function formatLoaded(
  format: Format,
  rows: number,
  pages: number | undefined,
): string {
  const text = formatRows(format, rows);
  if (pages === undefined) {
    return format("loaded", { rows: text });
  }
  return format("loaded-in-pages", { rows: text, pages });
}
