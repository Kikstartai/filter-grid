import { encodeDraftTip, encodeTip } from "./cell-tip.ts";
import { resolveUnavailableReason } from "./edit-text.ts";
import type { SessionCore } from "./session-core.ts";
import type { SheetLink } from "../../ui/sheet-link.ts";

export interface Problems {
  getUnavailableReason: () => string | null;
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
    getUnavailableReason: () => {
      const { editLimit, text } = core.settings();
      return resolveUnavailableReason(drafts.getSummary(), editLimit, text);
    },
    goToProblem,
    goToFirstProblem: () => {
      problemAt = -1;
      goToProblem();
    },
    getTip: () => {
      const { notice } = core.status.get();
      if (notice) {
        return encodeTip(notice);
      }
      const draft = sheet.getActiveDraft();
      const plain = draft?.type === "invalid" || draft?.type === "refused";
      return draft && plain
        ? encodeDraftTip(core.def, core.settings().text, draft)
        : null;
    },
  };
}
