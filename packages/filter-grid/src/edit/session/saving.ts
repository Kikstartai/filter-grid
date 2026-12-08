import type { EditFailure } from "../../model/edits.ts";
import type { Problem } from "../../model/problems.ts";
import { saveDrafts } from "../save-drafts.ts";
import { describeSaveFailure, describeSaveRefusal } from "./edit-text.ts";

import type { Problems } from "./problems.ts";
import type { SessionCore } from "./session-core.ts";
import type { TextEditing } from "../../ui/text-editing.ts";

export interface SavingDeps {
  text: TextEditing;
  problems: Problems;
}

export interface Saving {
  save: (stay?: boolean) => Promise<boolean>;
  cancel: () => void;
  dropDrafts: () => boolean;
}

export function createSaving(
  core: SessionCore,
  { text, problems }: SavingDeps,
): Saving {
  const { def, drafts, rows, query } = core;

  const refuseSave = (failures: EditFailure[]) => {
    const { failure, announcement } = describeSaveRefusal(
      failures,
      drafts,
      core.settings().text,
      "edit-save-refused",
    );
    core.patch({ saving: false, failure });
    core.announce(announcement);
    problems.goToFirstProblem();
  };

  const failRequest = (problem: Problem) => {
    const failure = describeSaveFailure(problem, core.settings().text);
    core.patch({ saving: false, failure });
    core.announce(failure);
  };

  const dropDrafts = () => {
    if (core.status.get().saving) {
      return false;
    }
    text.cancel();
    drafts.reset();
    core.patch({ notice: null, failure: null, prompt: null });
    return true;
  };
  return {
    dropDrafts,
    save: async (stay = false) => {
      text.end();
      const held = problems.getUnavailableReason();
      if (core.status.get().saving) {
        return false;
      }
      if (held !== null) {
        core.announce(held);
        problems.goToFirstProblem();
        return false;
      }
      const { source } = core.settings();
      core.patch({ saving: true, failure: null, notice: null });
      const outcome = await saveDrafts({
        def,
        source,
        rows,
        drafts,
        reloadSummaries: core.reloadSummaries,
      });
      if (outcome.type === "refused") {
        refuseSave(outcome.failures);
        return false;
      }
      if (outcome.type === "failed") {
        failRequest(outcome.problem);
        return false;
      }
      core.patch({ saving: false });
      core.announce(
        core.settings().text.format("edit-saved", { count: outcome.count }),
      );
      if (!stay) {
        query.setEdit(false);
      }
      return true;
    },
    cancel: () => {
      if (dropDrafts()) {
        query.setEdit(false);
      }
    },
  };
}
