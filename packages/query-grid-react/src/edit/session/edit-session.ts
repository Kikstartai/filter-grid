import type { DraftStore } from "@kikstart/query-grid/edit";
import type { GridRow, Store } from "@kikstart/query-grid";

import { createConflicts, type Conflicts } from "./conflicts.ts";
import { createEditKeys, type EditKeys } from "./edit-keys.ts";
import { createHistoryGuard } from "./history-guard.ts";
import { createLeaving, type Leaving } from "./leaving.ts";
import { createProblems, type Problems } from "./problems.ts";
import { createSaving, type Saving } from "./saving.ts";
import {
  createSessionCore,
  type EditSessionDeps,
  type EditSettings,
  type EditStatus,
} from "./session-core.ts";
import { createSheetLink, type SheetLink } from "./sheet-link.ts";
import { createTextEditing, type TextEditing } from "./text-editing.ts";

// One Edit mode, from the Edit press to Save or Cancel, as plain objects split by job; the owner of Edit mode creates it and React only draws it.
export interface EditSession {
  drafts: DraftStore;
  status: Store<EditStatus>;
  configure: (settings: EditSettings) => void;
  keyOf: (row: GridRow) => string;
  sheet: SheetLink;
  text: TextEditing;
  keys: EditKeys;
  problems: Problems;
  saving: Saving;
  conflicts: Conflicts;
  leaving: Leaving;
}

export function createEditSession(deps: EditSessionDeps): EditSession {
  const core = createSessionCore(deps);
  const sheet = createSheetLink(core);
  const text = createTextEditing(core, sheet);
  const history = createHistoryGuard();
  const problems = createProblems(core, sheet);
  const saving = createSaving(core, {
    text,
    problems,
    release: history.release,
  });
  return {
    drafts: core.drafts,
    status: core.status,
    configure: core.configure,
    keyOf: core.keyOf,
    sheet,
    text,
    keys: createEditKeys(core, { sheet, text, saving }),
    problems,
    saving,
    conflicts: createConflicts(core, sheet),
    leaving: createLeaving(core, { text, saving, history }),
  };
}
