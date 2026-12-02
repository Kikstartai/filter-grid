import { listEditableFields } from "@kikstart/filter-grid";

import {
  useCurrency,
  useLocale,
  useMessages,
  type FilterGridMessages,
} from "../components/messages.tsx";
import { useFilterGridMeta } from "../react/filter-grid-context.tsx";

export interface EditText {
  messages: FilterGridMessages;
  locale: string;
  currency: string | undefined;
}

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

// The memory source checks the same fields, but a server grid edits only when it can save too.
export function useEditable(): string[] {
  const { def, editable, source } = useFilterGridMeta();
  return source.features.saveEdits ? listEditableFields(def, editable) : [];
}

export function useEditLimit(): number {
  return useFilterGridMeta().editLimit;
}
