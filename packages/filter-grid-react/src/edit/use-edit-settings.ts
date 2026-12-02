import { DEFAULT_LIMITS } from "@kikstart/filter-grid";

import {
  useCurrency,
  useLocale,
  useMessages,
  type FilterGridMessages,
} from "../components/messages.tsx";
import { useLimitsState } from "../react/filter-grid-hooks.ts";

export interface EditText {
  messages: FilterGridMessages;
  locale: string;
  currency: string | undefined;
}

const NOT_EDITABLE: string[] = [];

export type NoteType = "cell" | "locked" | "changed";

function encodeIdPart(part: string): string {
  return part.replace(
    /[^A-Za-z0-9]/g,
    (char) => `_${char.charCodeAt(0).toString(16)}_`,
  );
}

export function noteId(
  grid: string,
  noteType: NoteType,
  ...parts: string[]
): string {
  return [
    "qg-edit",
    encodeIdPart(grid),
    noteType,
    ...parts.map(encodeIdPart),
  ].join("-");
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
