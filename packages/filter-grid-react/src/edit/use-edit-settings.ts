import { formatCell } from "@kikstart/filter-grid/messages";
import { useFormat, useValueFormat } from "../ui/messages.tsx";
import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import { useFormatGridProblem } from "../provider/filter-grid-hooks.ts";
import type { EditSettings, EditText } from "@kikstart/filter-grid/edit";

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
  const view = useValueFormat();
  const formatGridProblem = useFormatGridProblem();
  return {
    ...view,
    format,
    formatProblem: formatGridProblem,
    formatCell: (field, value) => formatCell(format, field, value, view),
  };
}

export function useEditable(): string[] {
  return useFilterGridMeta().editable;
}

export function useEditLimit(): number {
  return useFilterGridMeta().editLimit;
}

export function useEditSettings(): EditSettings {
  const { source, editable, editLimit } = useFilterGridMeta();
  return { source, text: useEditText(), editable, editLimit };
}
