import { getField } from "@kikstart/query-grid";

import { describeDraft, resolveHeldReason } from "./edit-text.ts";
import type { SessionCore } from "./session-core.ts";
import type { SheetLink } from "./sheet-link.ts";

// What stands in Save's way and where: the held reason, the walk through the cells to fix, and the reason the active cell shows.
export interface Problems {
  getHeldReason: () => string | null;
  goToProblem: () => void;
  goToFirstProblem: () => void;
  getTip: () => string | null;
}

export function createProblems(core: SessionCore, sheet: SheetLink): Problems {
  const { drafts } = core;
  let problemAt = -1;

  const goToProblem = () => {
    const problems = drafts.listProblems();
    if (problems.length === 0) {
      return;
    }
    problemAt = (problemAt + 1) % problems.length;
    sheet.reveal([problems[problemAt]]);
  };

  return {
    getHeldReason: () => {
      const { editLimit, text } = core.settings();
      return resolveHeldReason(drafts.getSummary(), editLimit, text);
    },
    goToProblem,
    goToFirstProblem: () => {
      problemAt = -1;
      goToProblem();
    },
    getTip: () => {
      const { notice } = core.status.get();
      if (notice) {
        return JSON.stringify([notice.id, notice.field, notice.reason]);
      }
      const draft = sheet.getActiveDraft();
      const field = draft ? getField(core.def, draft.field) : null;
      const plain = draft?.kind === "invalid" || draft?.kind === "refused";
      if (!draft || !field || !plain) {
        return null;
      }
      return JSON.stringify([
        draft.id,
        draft.field,
        describeDraft(core.settings().text, field, draft),
      ]);
    },
  };
}
