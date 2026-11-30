import { getField } from "@kikstart/query-grid";
import type { Draft } from "@kikstart/query-grid/edit";

import type { GridDef } from "../../components/fields.ts";
import type { EditText } from "../use-edit-settings.ts";
import { describeDraft } from "./edit-text.ts";

export interface CellTip {
  id: string;
  field: string;
  reason: string;
}

// A tip travels as a string, so a store read stays equal until the tip itself changes.
export function encodeTip(tip: CellTip): string {
  return JSON.stringify([tip.id, tip.field, tip.reason]);
}

export function decodeTip(key: string): CellTip {
  const [id, field, reason] = JSON.parse(key) as [string, string, string];
  return { id, field, reason };
}

export function encodeDraftTip(
  def: GridDef,
  text: EditText,
  draft: Draft,
): string | null {
  const field = getField(def, draft.field);
  return field
    ? encodeTip({
        id: draft.id,
        field: draft.field,
        reason: describeDraft(text, field, draft),
      })
    : null;
}
