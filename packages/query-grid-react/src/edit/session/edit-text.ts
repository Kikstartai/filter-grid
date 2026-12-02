import type { FieldType } from "@kikstart/query-grid";
import type { Draft, DraftSummary } from "@kikstart/query-grid/edit";

import type { FieldDef } from "../../components/fields.ts";
import {
  countParams,
  formatCell,
  formatProblemMessage,
  type QueryGridMessages,
} from "../../components/messages.tsx";
import type { EditText } from "../use-edit-settings.ts";

export const EDITOR_TYPES: FieldType[] = ["text"];

// Pure, so a component that renders a reason passes in everything it depends on and the compiler never caches a stale one.
export function resolveReadOnlyReason(
  field: FieldDef,
  editable: string[],
  messages: QueryGridMessages,
): string | null {
  if (!editable.includes(field.key)) {
    return messages.editReadOnly({ label: field.label });
  }
  return EDITOR_TYPES.includes(field.type)
    ? null
    : messages.editNoEditor({ label: field.label });
}

export function listReadOnlyReasons(
  fields: FieldDef[],
  editable: string[],
  messages: QueryGridMessages,
): Record<string, string> {
  return Object.fromEntries(
    fields.flatMap((field) => {
      const reason = resolveReadOnlyReason(field, editable, messages);
      return reason === null ? [] : [[field.key, reason]];
    }),
  );
}

export function resolveUnavailableReason(
  summary: DraftSummary,
  editLimit: number,
  { messages, locale }: EditText,
): string | null {
  if (summary.changes === 0) {
    return messages.editUnavailableNothing;
  }
  if (summary.problems > 0) {
    return messages.editUnavailableProblems(
      countParams(summary.problems, locale),
    );
  }
  return summary.changes > editLimit
    ? messages.editUnavailableLimit(countParams(editLimit, locale))
    : null;
}

export function describeDraft(
  text: EditText,
  field: FieldDef,
  draft: Draft,
): string {
  const { messages, locale, currency } = text;
  if (draft.kind === "changed") {
    return messages.editChanged;
  }
  if (draft.kind === "conflict") {
    const value = formatCell(messages, field, draft.current, locale, currency);
    return value === ""
      ? messages.editConflictEmpty
      : messages.editConflict({ value });
  }
  return draft.problem
    ? formatProblemMessage(messages, draft.problem, locale)
    : "";
}
