import type { DataSource } from "../model/data-source.ts";
import type { EditFailure } from "../model/edits.ts";
import type { BaseGridDef, GridRow } from "../model/grid-def.ts";
import { toProblem, type Problem } from "../model/problems.ts";
import { patchSavedRows, type RowStore } from "../model/row-store.ts";
import type { DraftStore } from "./draft-store.ts";

export interface SaveDraftsDeps {
  def: BaseGridDef;
  source: DataSource;
  rows: RowStore;
  drafts: DraftStore;
  reloadSummaries: () => void;
}

export interface DraftsSaved {
  type: "saved";
  count: number;
}

export interface DraftsRefused {
  type: "refused";
  failures: EditFailure[];
}

export interface DraftsFailed {
  type: "failed";
  problem: Problem;
}

export type SaveOutcome = DraftsSaved | DraftsRefused | DraftsFailed;

function patchConflicts(rows: RowStore, failures: EditFailure[]): void {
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
}

// The one save every editor makes: one request for all the drafts, then the saved rows patched in or each failure marked on its draft.
export async function saveDrafts({
  def,
  source,
  rows,
  drafts,
  reloadSummaries,
}: SaveDraftsDeps): Promise<SaveOutcome> {
  const edits = drafts.listEdits();
  let written: GridRow[];
  try {
    const result = await source.saveEdits(edits);
    if (!result.saved) {
      drafts.markFailures(result.failures);
      patchConflicts(rows, result.failures);
      return { type: "refused", failures: result.failures };
    }
    written = result.rows;
  } catch (error) {
    return { type: "failed", problem: toProblem(error) };
  }
  drafts.reset();
  patchSavedRows(def, source, rows, written);
  reloadSummaries();
  return { type: "saved", count: edits.length };
}
