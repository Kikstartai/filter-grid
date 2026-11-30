"use client";

import { formatCount, type GridRow } from "@kikstart/query-grid";
import type { Draft, RowDrafts } from "@kikstart/query-grid/edit";

import type { FieldDef } from "../../components/fields.ts";
import type {
  EditCellView,
  EditRowProps,
  EditRowView,
  EditorProps,
  GridEditing,
} from "../../components/grid-edit.ts";
import { useLocale, useMessages } from "../../components/messages.tsx";
import { useStoreValue } from "../../components/use-store-value.ts";
import { useQueryGridMeta } from "../../react/query-grid-context.tsx";
import { useQueryState } from "../../react/query-grid-hooks.ts";
import { CellInput } from "../components/cell-input.tsx";
import { describeDraft, resolveReadOnlyReason } from "./edit-text.ts";
import type { EditSession } from "./edit-session.ts";
import {
  noteId,
  useEditable,
  useEditText,
  type EditText,
} from "../use-edit-settings.ts";

// Every changed cell says the same thing, so they share one description; only a problem has its own.
function resolveNote(
  grid: string,
  id: string,
  field: string,
  draft: Draft | null,
  lockedNote: string | null,
): string | null {
  if (!draft) {
    return lockedNote;
  }
  return draft.kind === "changed"
    ? noteId(grid, "changed")
    : noteId(grid, id, field);
}

interface RowViewInput {
  id: string;
  grid: string;
  fields: FieldDef[];
  editable: string[];
  text: EditText;
  row: GridRow;
  drafts: RowDrafts | null;
  editingField: string | null;
  matches: boolean;
}

function buildRowView(input: RowViewInput): EditRowView {
  const { id, grid, fields, text, row, drafts } = input;
  const shown: GridRow = { ...row };
  const unmatched = input.matches ? null : text.messages.editUnmatched;
  const cells: Record<string, EditCellView> = {};
  for (const field of fields) {
    const draft = drafts?.[field.key] ?? null;
    const lockedReason = resolveReadOnlyReason(
      field,
      input.editable,
      text.messages,
    );
    if (draft) {
      shown[field.key] =
        draft.kind === "conflict" ? draft.current : draft.value;
    }
    const lockedNote =
      lockedReason === null ? null : noteId(grid, "locked", field.key);
    cells[field.key] = {
      mark: draft?.kind ?? null,
      readOnly: lockedReason !== null,
      reason: draft
        ? [describeDraft(text, field, draft), unmatched]
            .filter(Boolean)
            .join(" ")
        : null,
      describedBy: resolveNote(grid, id, field.key, draft, lockedNote),
      text: draft?.kind === "invalid" ? draft.text : null,
      editing: input.editingField === field.key,
    };
  }
  return { row: shown, unmatched, cells };
}

interface SessionRowProps extends EditRowProps {
  session: EditSession;
}

// A row reads only its own drafts and whether one of its cells is being edited, so a key press draws one row.
function EditRow({ session, row, children }: SessionRowProps) {
  const { def, source } = useQueryGridMeta();
  const text = useEditText();
  const query = useQueryState();
  const editable = useEditable();
  const id = session.keyOf(row);
  const drafts = useStoreValue(session.drafts.subscribe, () =>
    session.drafts.getRow(id),
  );
  const editingField = useStoreValue(session.text.subscribeEditing, () =>
    session.text.getEditingField(id),
  );
  const patched: GridRow = { ...row };
  for (const draft of Object.values(drafts ?? {})) {
    if (draft.kind === "changed") {
      patched[draft.field] = draft.value;
    }
  }
  return children(
    buildRowView({
      id,
      grid: def.id,
      fields: def.fields,
      editable,
      text,
      row,
      drafts,
      editingField,
      matches: drafts === null || source.matchesRow(query, patched),
    }),
  );
}

interface SessionEditorProps extends EditorProps {
  session: EditSession;
}

function CellEditor({ session, field, index }: SessionEditorProps) {
  const messages = useMessages();
  const locale = useLocale();
  return (
    <CellInput
      label={messages.editorLabel({
        label: field.label,
        row: formatCount(index + 1, locale),
      })}
      bind={session.text.bindInput}
      onBlur={session.text.end}
    />
  );
}

export type GridEditParts = Omit<GridEditing, "readOnly">;

// What the grid's parts get from a session, made once per session so the grid's rows keep their component types.
export function createGridEditParts(session: EditSession): GridEditParts {
  return {
    Row: function SessionRow(props: EditRowProps) {
      return <EditRow session={session} {...props} />;
    },
    Editor: function SessionCellEditor(props: EditorProps) {
      return <CellEditor session={session} {...props} />;
    },
    attachSheet: session.sheet.attach,
    onCellKeyDown: session.keys.onCellKeyDown,
    onCellDoubleClick: session.keys.onCellDoubleClick,
  };
}
