import { IntlMessageFormat } from "intl-messageformat";

import type { Problem } from "../model/problems.ts";
import EN from "./en.json" with { type: "json" };

export type Messages = typeof EN;

type LeafPaths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${LeafPaths<T[K]>}`;
}[keyof T & string];

export type MessageKey = LeafPaths<Messages>;

export type ErrorKey = `errors.${string}`;

export type PeriodKey = `periods.${string}`;

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends string ? string : DeepPartial<T[K]>;
};

export type PartialMessages = DeepPartial<
  Omit<Messages, "errors" | "periods">
> & {
  errors?: Record<string, string>;
  periods?: Record<string, string>;
};

export type MessageParams = Record<string, string | number>;

export type MessageSource =
  | PartialMessages
  | readonly PartialMessages[]
  | undefined;

export type Format = (
  key: MessageKey | ErrorKey | PeriodKey,
  params?: MessageParams,
) => string;

const formatters = new Map<string, Map<string, IntlMessageFormat | null>>();

function parseFormatter(
  text: string,
  locale: string,
): IntlMessageFormat | null {
  try {
    return new IntlMessageFormat(text, locale, undefined, { ignoreTag: true });
  } catch {
    return null;
  }
}

function getFormatter(text: string, locale: string): IntlMessageFormat | null {
  let byText = formatters.get(locale);
  if (!byText) {
    byText = new Map();
    formatters.set(locale, byText);
  }
  let formatter = byText.get(text);
  if (formatter === undefined) {
    formatter = parseFormatter(text, locale);
    byText.set(text, formatter);
  }
  return formatter;
}

// Codes arrive from servers, so only a map's own keys resolve: errors.constructor finds nothing.
function getText(messages: unknown, path: string[]): string | null {
  let node = messages;
  for (const segment of path) {
    if (
      typeof node !== "object" ||
      node === null ||
      !Object.hasOwn(node, segment)
    ) {
      return null;
    }
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === "string" ? node : null;
}

function formatText(
  text: string,
  locale: string,
  params: MessageParams,
): string | null {
  const formatter = getFormatter(text, locale);
  if (formatter === null) {
    return null;
  }
  try {
    const result = formatter.format(params);
    return typeof result === "string" ? result : null;
  } catch {
    return null;
  }
}

function listSources(messages: MessageSource): readonly unknown[] {
  if (messages === undefined) {
    return [EN];
  }
  return Array.isArray(messages) ? [...messages, EN] : [messages, EN];
}

function formatFound(
  messages: MessageSource,
  locale: string,
  key: string,
  params: MessageParams,
): string | null {
  const path = key.split(".");
  for (const source of listSources(messages)) {
    const text = getText(source, path);
    const formatted = text === null ? null : formatText(text, locale, params);
    if (formatted !== null) {
      return formatted;
    }
  }
  return null;
}

export function formatMessage(
  messages: MessageSource,
  locale: string,
  key: MessageKey | ErrorKey | PeriodKey,
  params: MessageParams = {},
): string {
  return formatFound(messages, locale, key, params) ?? key;
}

export function formatProblem(
  messages: MessageSource,
  locale: string,
  problem: Problem,
): string {
  const { field, op, label, opLabel } = problem.params;
  const params: MessageParams = {
    ...problem.params,
    code: problem.code,
    label: String(label ?? field ?? ""),
    opLabel: String(opLabel ?? op ?? ""),
  };
  return (
    formatFound(messages, locale, `errors.${problem.code}`, params) ??
    formatMessage(messages, locale, "error-fallback", params)
  );
}
