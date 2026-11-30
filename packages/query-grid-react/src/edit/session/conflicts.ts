import { getField } from "@kikstart/query-grid";
import type { CellRef } from "@kikstart/query-grid/edit";

import { describeDraft } from "./edit-text.ts";
import type { SessionCore } from "./session-core.ts";
import type { SheetLink } from "./sheet-link.ts";

// A cell that changed elsewhere since loading: whether the active cell is one, what its popover says, and the two ways out.
export interface Conflicts {
  isActiveConflict: () => boolean;
  getConflictTip: () => string | null;
  keepMine: (cells?: CellRef[]) => void;
  takeTheirs: (cells?: CellRef[]) => void;
  keepActiveMine: () => void;
  takeActiveTheirs: () => void;
}

export function createConflicts(
  core: SessionCore,
  sheet: SheetLink,
): Conflicts {
  const { drafts } = core;
  const listActive = (): CellRef[] => {
    const draft = sheet.getActiveDraft();
    return draft ? [draft] : [];
  };
  return {
    isActiveConflict: () => sheet.getActiveDraft()?.kind === "conflict",
    getConflictTip: () => {
      const draft = sheet.getActiveDraft();
      const field = draft ? getField(core.def, draft.field) : null;
      if (!draft || !field || draft.kind !== "conflict") {
        return null;
      }
      return JSON.stringify([
        draft.id,
        draft.field,
        describeDraft(core.settings().text, field, draft),
      ]);
    },
    keepMine: (cells) => drafts.keepMine(cells),
    takeTheirs: (cells) => drafts.takeTheirs(cells),
    keepActiveMine: () => drafts.keepMine(listActive()),
    takeActiveTheirs: () => drafts.takeTheirs(listActive()),
  };
}
