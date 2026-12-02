import { DEFAULT_LIMITS } from "@kikstart/query-grid";

import {
  useCurrency,
  useLocale,
  useMessages,
  type QueryGridMessages,
} from "../components/messages.tsx";
import { useLimitsState } from "../react/query-grid-hooks.ts";

export interface EditText {
  messages: QueryGridMessages;
  locale: string;
  currency: string | undefined;
}

const NOT_EDITABLE: string[] = [];

export function noteId(grid: string, ...parts: string[]): string {
  return ["qg-edit", grid, ...parts].join("-").replace(/[^\w-]/g, "_");
}

export function useEditText(): EditText {
  return {
    messages: useMessages(),
    locale: useLocale(),
    currency: useCurrency(),
  };
}

export function useEditable(): string[] {
  return useLimitsState()?.editable ?? NOT_EDITABLE;
}

export function useEditLimit(): number {
  return useLimitsState()?.editLimit ?? DEFAULT_LIMITS.editLimit;
}
