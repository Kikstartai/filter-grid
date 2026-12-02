import type { CellRef } from "@kikstart/filter-grid/edit";

import { encodeDraftTip } from "./cell-tip.ts";
import type { SessionCore } from "./session-core.ts";
import type { SheetLink } from "./sheet-link.ts";

export interface Conflicts {
  isActiveConflict: () => boolean;
  getConflictTip: () => string | null;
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
    isActiveConflict: () => sheet.getActiveDraft()?.type === "conflict",
    getConflictTip: () => {
      const draft = sheet.getActiveDraft();
      return draft?.type === "conflict"
        ? encodeDraftTip(core.def, core.settings().text, draft)
        : null;
    },
    keepActiveMine: () => drafts.keepMine(listActive()),
    takeActiveTheirs: () => drafts.takeTheirs(listActive()),
  };
}
