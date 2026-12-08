import type { BaseFieldDef, GridValue } from "../../model/grid-def.ts";
import { resolveReadOnlyCode } from "../../model/edits.ts";
import type { ValueFormat } from "../../model/format.ts";
import type { Problem } from "../../model/problems.ts";
import type { EditFailure } from "../../model/edits.ts";
import type { Draft, DraftStore, DraftSummary } from "../draft-store.ts";
import type { Format } from "../../messages/format-message.ts";

export interface EditText extends ValueFormat {
  format: Format;
  formatProblem: (problem: Problem) => string;
  formatCell: (field: BaseFieldDef, value: GridValue) => string;
}

// Pure, so a component that renders a reason passes in everything it depends on and the compiler never caches a stale one.
export function resolveReadOnlyReason(
  field: BaseFieldDef,
  editable: string[],
  format: Format,
): string | null {
  const code = resolveReadOnlyCode(field, editable);
  return code === null ? null : format(code, { label: field.label });
}

export function listReadOnlyReasons(
  fields: BaseFieldDef[],
  editable: string[],
  format: Format,
): Record<string, string> {
  return Object.fromEntries(
    fields.flatMap((field) => {
      const reason = resolveReadOnlyReason(field, editable, format);
      return reason === null ? [] : [[field.key, reason]];
    }),
  );
}

function resolveSaveUnavailable(
  summary: DraftSummary,
  editLimit: number,
  format: Format,
  problemsKey: "edit-unavailable-problems" | "row-panel-unavailable-problems",
): string | null {
  if (summary.changes === 0) {
    return format("edit-unavailable-nothing");
  }
  if (summary.problems > 0) {
    return format(problemsKey, { count: summary.problems });
  }
  return summary.changes > editLimit
    ? format("edit-unavailable-limit", { count: editLimit })
    : null;
}

export function resolveUnavailableReason(
  summary: DraftSummary,
  editLimit: number,
  { format }: EditText,
): string | null {
  return resolveSaveUnavailable(
    summary,
    editLimit,
    format,
    "edit-unavailable-problems",
  );
}

export function resolveRowUnavailableReason(
  summary: DraftSummary,
  editLimit: number,
  format: Format,
): string | null {
  return resolveSaveUnavailable(
    summary,
    editLimit,
    format,
    "row-panel-unavailable-problems",
  );
}

export interface SaveRefusal {
  failure: string | null;
  announcement: string;
}

export function describeSaveRefusal(
  failures: EditFailure[],
  drafts: DraftStore,
  { format, formatProblem }: EditText,
  refusedKey: "edit-save-refused" | "row-panel-save-refused",
): SaveRefusal {
  const unmatched = failures.find(
    (failure) => drafts.getDraft(failure.id, failure.field) === null,
  );
  const failure = unmatched
    ? format("edit-save-failed", { reason: formatProblem(unmatched) })
    : null;
  return {
    failure,
    announcement:
      failure ?? format(refusedKey, { count: drafts.getSummary().problems }),
  };
}

export function describeSaveFailure(
  problem: Problem,
  { format, formatProblem }: EditText,
): string {
  return format("edit-save-failed", { reason: formatProblem(problem) });
}

export function describeDraft(
  text: EditText,
  field: BaseFieldDef,
  draft: Draft,
): string {
  if (draft.type === "changed") {
    return text.format("edit-changed");
  }
  if (draft.type === "conflict") {
    const value = text.formatCell(field, draft.current);
    return value === ""
      ? text.format("edit-conflict-empty")
      : text.format("edit-conflict", { value });
  }
  return draft.problem ? text.formatProblem(draft.problem) : "";
}
