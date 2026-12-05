import { listEditableFields } from "@kikstart/filter-grid";

import {
  formatCell,
  useCurrency,
  useFormat,
  useFormatProblem,
  useLocale,
} from "../components/messages.tsx";
import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import { nameProblem } from "../provider/filter-grid-format.ts";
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
  const formatProblem = useFormatProblem();
  const { def } = useFilterGridMeta();
  return {
    format,
    formatProblem: (problem) =>
      formatProblem(nameProblem(format, def, problem)),
    formatCell: (field, value) =>
      formatCell(format, field, value, locale, currency),
    locale,
    currency,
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
