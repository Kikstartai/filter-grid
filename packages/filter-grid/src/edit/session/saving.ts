import { readRowKey, type GridRow } from "../../model/grid-def.ts";
import { toProblem } from "../../model/problems.ts";
import type { EditFailure } from "../../model/edits.ts";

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
    drafts.markFailures(failures);
    const theirs = new Map<string, Partial<GridRow>>();
    for (const failure of failures) {
      if (failure.code === "conflict") {
        theirs.set(failure.id, {
          ...theirs.get(failure.id),
          [failure.field]: failure.current ?? null,
        });
      }
    }
    rows.patchRows(theirs);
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

  const failRequest = (error: unknown) => {
    const { format, formatProblem } = core.settings().text;
    const failure = format("edit-save-failed", {
      reason: formatProblem(toProblem(error)),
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
      const edits = drafts.listEdits();
      const { source } = core.settings();
      core.patch({ saving: true, failure: null, notice: null });
      let written: GridRow[];
      try {
        const result = await source.saveEdits(edits);
        if (!result.saved) {
          refuseSave(result.failures);
          return false;
        }
        written = result.rows;
      } catch (error) {
        failRequest(error);
        return false;
      }
      const { format } = core.settings().text;
      drafts.reset();
      core.patch({ saving: false });
      const loaded = rows.getState().query;
      rows.patchRows(
        new Map(written.map((row) => [readRowKey(def, row), row])),
        (row) => source.matchesRow(loaded, row),
      );
      core.reloadSummaries();
      core.announce(format("edit-saved", { count: edits.length }));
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
