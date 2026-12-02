import {
  readRowKey,
  toProblem,
  type EditFailure,
  type GridRow,
} from "@kikstart/query-grid";

import {
  countParams,
  formatProblemMessage,
} from "../../components/messages.tsx";
import type { Problems } from "./problems.ts";
import type { SessionCore } from "./session-core.ts";
import type { TextEditing } from "./text-editing.ts";

export interface SavingDeps {
  text: TextEditing;
  problems: Problems;
  release: () => Promise<void> | null;
}

export interface Saving {
  save: (stay?: boolean) => Promise<boolean>;
  cancel: () => void;
}

export function createSaving(
  core: SessionCore,
  { text, problems, release }: SavingDeps,
): Saving {
  const { def, drafts, rows, query } = core;

  const refuseSave = (failures: EditFailure[]) => {
    const { messages, locale } = core.settings().text;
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
      ? messages.editSaveFailed({
          reason: formatProblemMessage(messages, unmatched, locale),
        })
      : null;
    core.patch({ saving: false, failure });
    core.announce(
      failure ??
        messages.editSaveRefused(
          countParams(drafts.getSummary().problems, locale),
        ),
    );
    problems.goToFirstProblem();
  };

  const failRequest = (error: unknown) => {
    const { messages, locale } = core.settings().text;
    const failure = messages.editSaveFailed({
      reason: formatProblemMessage(messages, toProblem(error), locale),
    });
    core.patch({ saving: false, failure });
    core.announce(failure);
  };

  return {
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
      const { messages, locale } = core.settings().text;
      drafts.reset();
      const released = release();
      core.patch({ saving: false });
      const loaded = rows.getState().query;
      rows.patchRows(
        new Map(written.map((row) => [readRowKey(def, row), row])),
        (row) => source.matchesRow(loaded, row),
      );
      core.reloadSummaries();
      core.announce(messages.editSaved(countParams(edits.length, locale)));
      await released;
      if (!stay) {
        query.setEdit(false);
      }
      return true;
    },
    cancel: () => {
      if (core.status.get().saving) {
        return;
      }
      text.cancel();
      drafts.reset();
      core.patch({ notice: null, failure: null });
      const released = release();
      if (released) {
        void released.then(() => query.setEdit(false));
        return;
      }
      query.setEdit(false);
    },
  };
}
