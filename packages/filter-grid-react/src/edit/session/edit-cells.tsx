"use client";

import {
  formatCount,
  type GridRow,
  type BaseFieldDef,
} from "@kikstart/filter-grid";
import type { Draft, RowDrafts } from "@kikstart/filter-grid/edit";

import { use } from "react";

import {
  GridEditContext,
  type EditCellView,
  type EditRowProps,
  type EditRowView,
  type EditorProps,
  type GridEditing,
} from "../../components/grid-edit.ts";
import { useLocale, useFormat } from "../../components/messages.tsx";
import { useStoreValue } from "../../components/use-store-value.ts";
import { useFilterGridMeta } from "../../provider/filter-grid-context.tsx";
import { useQueryState } from "../../provider/filter-grid-hooks.ts";
import { CellInput } from "../components/cell-input.tsx";
import { describeDraft } from "@kikstart/filter-grid/edit";
import type { EditSession } from "@kikstart/filter-grid/edit";
import type { EditText } from "@kikstart/filter-grid/edit";
import { noteId, useEditText } from "../use-edit-settings.ts";

const NO_READ_ONLY: Record<string, string> = {};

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
  return draft.type === "changed"
    ? noteId(grid, "changed")
    : noteId(grid, "cell", id, field);
}

interface RowViewInput {
  id: string;
  grid: string;
  fields: BaseFieldDef[];
  readOnly: Record<string, string>;
  text: EditText;
  row: GridRow;
  drafts: RowDrafts | null;
  editingField: string | null;
  matches: boolean;
}

function buildRowView(input: RowViewInput): EditRowView {
  const { id, grid, fields, text, row, drafts } = input;
  // A row with no drafts keeps its identity, so starting an edit leaves its other cells drawn as they were.
  const shown: GridRow = drafts === null ? row : { ...row };
  const unmatched = input.matches ? null : text.format("edit-unmatched");
  const cells: Record<string, EditCellView> = {};
  for (const field of fields) {
    const draft = drafts?.[field.key] ?? null;
    if (draft) {
      shown[field.key] =
        draft.type === "conflict" ? draft.current : draft.value;
    }
    const readOnly = field.key in input.readOnly;
    const lockedNote = readOnly ? noteId(grid, "locked", field.key) : null;
    cells[field.key] = {
      mark: draft?.type ?? null,
      readOnly,
      reason: draft
        ? [describeDraft(text, field, draft), unmatched]
            .filter(Boolean)
            .join(" ")
        : null,
      describedBy: resolveNote(grid, id, field.key, draft, lockedNote),
      text: draft?.type === "invalid" ? draft.text : null,
      editing: input.editingField === field.key,
    };
  }
  return { row: shown, unmatched, cells };
}

function applyChanged(row: GridRow, drafts: RowDrafts): GridRow {
  const patched: GridRow = { ...row };
  for (const draft of Object.values(drafts)) {
    if (draft.type === "changed") {
      patched[draft.field] = draft.value;
    }
  }
  return patched;
}

interface SessionRowProps extends EditRowProps {
  session: EditSession;
}

function EditRow({ session, row, children }: SessionRowProps) {
  const { def, source } = useFilterGridMeta();
  const text = useEditText();
  const query = useQueryState();
  const readOnly = use(GridEditContext)?.readOnly ?? NO_READ_ONLY;
  const id = session.keyOf(row);
  const drafts = useStoreValue(session.drafts.subscribe, () =>
    session.drafts.getRow(id),
  );
  const editingField = useStoreValue(session.text.subscribeEditing, () =>
    session.text.getEditingField(id),
  );
  return children(
    buildRowView({
      id,
      grid: def.id,
      fields: def.fields,
      readOnly,
      text,
      row,
      drafts,
      editingField,
      matches:
        drafts === null || source.matchesRow(query, applyChanged(row, drafts)),
    }),
  );
}

interface SessionEditorProps extends EditorProps {
  session: EditSession;
}

function CellEditor({ session, field, index }: SessionEditorProps) {
  const format = useFormat();
  const locale = useLocale();
  return (
    <CellInput
      label={format("editor-label", {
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
