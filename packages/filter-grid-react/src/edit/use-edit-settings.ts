import {
  formatCell,
  useCurrency,
  useFormat,
  useLocale,
} from "../components/messages.tsx";
import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import { useFormatGridProblem } from "../provider/filter-grid-hooks.ts";
import type { EditText } from "@kikstart/filter-grid/edit";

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
  const format = useFormat();
  const locale = useLocale();
  const currency = useCurrency();
  const formatGridProblem = useFormatGridProblem();
  return {
    format,
    formatProblem: formatGridProblem,
    formatCell: (field, value) =>
      formatCell(format, field, value, locale, currency),
    locale,
    currency,
  };
}

export function useEditable(): string[] {
  return useFilterGridMeta().editable;
}

export function useEditLimit(): number {
  return useFilterGridMeta().editLimit;
}
