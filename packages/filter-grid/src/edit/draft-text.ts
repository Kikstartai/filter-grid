import type { BaseFieldDef, GridValue } from "../model/grid-def.ts";
import {
  formatCellText,
  parseCellText,
  type CellTextOptions,
} from "./cell-text.ts";
import type { CellRef, DraftStore } from "./draft-store.ts";

// The text an editor starts from: an invalid draft's own text, else the draft's value or the saved one, as editing text.
export function readDraftText(
  drafts: DraftStore,
  field: BaseFieldDef,
  ref: CellRef,
  saved: GridValue,
  options: CellTextOptions,
): string {
  const draft = drafts.getDraft(ref.id, ref.field);
  if (draft?.text !== null && draft?.text !== undefined) {
    return draft.text;
  }
  return formatCellText(field, draft ? draft.value : saved, options);
}

export function commitDraftText(
  drafts: DraftStore,
  field: BaseFieldDef,
  ref: CellRef,
  text: string,
  expected: GridValue,
  options: CellTextOptions,
): void {
  const parsed = parseCellText(field, text, options);
  if (parsed.ok) {
    drafts.setValue(ref, parsed.value, expected);
    return;
  }
  drafts.setInvalid(
    ref,
    text,
    { code: parsed.code, params: parsed.params },
    expected,
  );
}
