"use client";

import { createContext, use, type ReactNode } from "react";

import {
  DEFAULT_LOCALE,
  resolveTimeZone,
  type Problem,
  type ValueFormat,
} from "@kikstart/filter-grid";
import {
  formatMessage,
  formatProblem,
  type Format,
  type PartialMessages,
} from "@kikstart/filter-grid/messages";

export { formatList } from "@kikstart/filter-grid";
export {
  formatBoolean,
  formatCappedCount,
  formatCell,
  formatLoaded,
  formatOpLabel,
  formatRows,
} from "@kikstart/filter-grid/messages";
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
