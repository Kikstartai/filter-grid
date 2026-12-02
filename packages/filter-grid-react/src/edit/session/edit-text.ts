import type { FieldType, BaseFieldDef } from "@kikstart/filter-grid";
import type { Draft, DraftSummary } from "@kikstart/filter-grid/edit";

import {
  countParams,
  formatCell,
  formatProblemMessage,
  type FilterGridMessages,
} from "../../components/messages.tsx";
import type { EditText } from "../use-edit-settings.ts";

export const EDITOR_TYPES: FieldType[] = ["text"];

// Pure, so a component that renders a reason passes in everything it depends on and the compiler never caches a stale one.
export function resolveReadOnlyReason(
  field: BaseFieldDef,
  editable: string[],
  messages: FilterGridMessages,
): string | null {
  if (!editable.includes(field.key)) {
    return messages.editReadOnly({ label: field.label });
  }
  return EDITOR_TYPES.includes(field.type)
    ? null
    : messages.editNoEditor({ label: field.label });
}

export function listReadOnlyReasons(
  fields: BaseFieldDef[],
  editable: string[],
  messages: FilterGridMessages,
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
  field: BaseFieldDef,
  draft: Draft,
): string {
  const { messages, locale, currency } = text;
  if (draft.type === "changed") {
    return messages.editChanged;
  }
  if (draft.type === "conflict") {
    const value = formatCell(messages, field, draft.current, locale, currency);
    return value === ""
      ? messages.editConflictEmpty
      : messages.editConflict({ value });
  }
  return draft.problem
    ? formatProblemMessage(messages, draft.problem, locale)
    : "";
}
