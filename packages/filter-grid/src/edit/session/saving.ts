import type { EditFailure } from "../../model/edits.ts";
import type { Problem } from "../../model/problems.ts";
import { saveDrafts } from "../save-drafts.ts";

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
    const { format, formatProblem } = core.settings().text;
    const unmatched = failures.find(
      (failure) => drafts.getDraft(failure.id, failure.field) === null,
    );
    const failure = unmatched
      ? format("edit-save-failed", {
          reason: formatProblem(unmatched),
        })
      : null;
    core.patch({ saving: false, failure });
    core.announce(
      failure ??
        format("edit-save-refused", {
          count: drafts.getSummary().problems,
        }),
    );
    problems.goToFirstProblem();
  };

  const failRequest = (problem: Problem) => {
    const { format, formatProblem } = core.settings().text;
    const failure = format("edit-save-failed", {
      reason: formatProblem(problem),
    });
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
