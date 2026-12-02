import type { GridCell, InlineEdit } from "@ui-sdk/core";

import {
  createEmitter,
  fromEditKey,
  getField,
  toEditKey,
  type GridRow,
  type GridValue,
} from "@kikstart/query-grid";
import type { CellRef } from "@kikstart/query-grid/edit";
import { formatCellText, parseCellText } from "@kikstart/query-grid/edit";

import type { SessionCore } from "./session-core.ts";
import type { FieldRef, SheetLink } from "./sheet-link.ts";

export type EditMode = "typing" | "caret";

export interface EditStart {
  mode: EditMode;
  caret: number | null;
}

export interface AttachedEditor {
  edit: InlineEdit;
  readEditing: () => string | null;
  subscribe: (listener: () => void) => () => void;
}

export interface TextEditing {
  attachEditor: (editor: AttachedEditor) => () => void;
  subscribeEditing: (listener: () => void) => () => void;
  getEditingField: (rowId: string) => string | null;
  isEditing: () => boolean;
  getMode: () => EditMode;
  isRightToLeft: () => boolean;
  readEditText: (id: string) => string;
  commitText: (id: string, text: string) => void;
  start: (
    cell: GridCell,
    start: EditStart,
    event: Event,
    text?: string,
  ) => boolean;
  end: () => void;
  cancel: () => void;
  toggleMode: () => void;
  clearCell: (cell: GridCell) => void;
  bindInput: (el: HTMLInputElement) => () => void;
}

export function createTextEditing(
  core: SessionCore,
  sheet: SheetLink,
): TextEditing {
  const { def, drafts } = core;
  const editingChanged = createEmitter();
  let editor: AttachedEditor | null = null;
  let caret: number | null = null;
  let mode: EditMode = "typing";
  let input: HTMLInputElement | null = null;
  let editingRow: GridRow | null = null;

  const readEditing = () => editor?.readEditing() ?? null;
  const textOptions = () => {
    const { locale, currency } = core.settings().text;
    return { locale, currency };
  };

  // The row of the cell being edited is kept from its start, so reading and committing it never searches the loaded rows.
  const baseValue = (ref: CellRef, row: GridRow | null): GridValue => {
    const held =
      row !== null && core.keyOf(row) === ref.id
        ? row
        : core.rows.getState().rows.find((item) => core.keyOf(item) === ref.id);
    return held?.[ref.field] ?? null;
  };

  const claimCell = (cell: GridCell): FieldRef | null => {
    const ref = sheet.refOf(cell);
    if (!ref) {
      return null;
    }
    if (!core.isEditable(ref.fieldDef)) {
      core.refuse(ref, ref.fieldDef);
      return null;
    }
    core.clearNotice();
    return ref;
  };

  const readEditText = (id: string): string => {
    const ref = fromEditKey(id);
    const field = getField(def, ref.field);
    if (!field) {
      return "";
    }
    const draft = drafts.getDraft(ref.id, ref.field);
    if (draft?.text !== null && draft?.text !== undefined) {
      return draft.text;
    }
    return formatCellText(
      field,
      draft ? draft.value : baseValue(ref, editingRow),
      textOptions(),
    );
  };

  const commitCell = (ref: CellRef, row: GridRow | null, text: string) => {
    const field = getField(def, ref.field);
    if (!field) {
      return;
    }
    const parsed = parseCellText(field, text, textOptions());
    const expected = baseValue(ref, row);
    if (parsed.ok) {
      drafts.setValue(ref, parsed.value, expected);
      return;
    }
    drafts.setInvalid(
      ref,
      text,
      { code: parsed.code, params: parsed.params },
      expected,
    );
  };

  const commitText = (id: string, text: string) =>
    commitCell(fromEditKey(id), editingRow, text);

  return {
    attachEditor: (next) => {
      editor = next;
      const stop = next.subscribe(editingChanged.emit);
      return () => {
        stop();
        if (editor === next) {
          editor = null;
        }
      };
    },
    subscribeEditing: editingChanged.add,
    getEditingField: (rowId) => {
      const editing = readEditing();
      const prefix = toEditKey(rowId, "");
      return editing?.startsWith(prefix) ? editing.slice(prefix.length) : null;
    },
    isEditing: () => readEditing() !== null,
    getMode: () => mode,
    isRightToLeft: () =>
      input !== null && getComputedStyle(input).direction === "rtl",
    readEditText,
    commitText,
    start: (cell, start, event, text) => {
      const ref = claimCell(cell);
      if (!ref) {
        return false;
      }
      editingRow = ref.row;
      caret = start.caret;
      mode = start.mode;
      return (
        editor?.edit.start(toEditKey(ref.id, ref.field), {
          reason: text === undefined ? "edit-key" : "type",
          event,
          text,
        }) ?? false
      );
    },
    end: () => {
      if (readEditing() !== null) {
        editor?.edit.end("imperative");
      }
    },
    cancel: () => {
      if (readEditing() !== null) {
        editor?.edit.cancel();
      }
    },
    toggleMode: () => {
      mode = mode === "typing" ? "caret" : "typing";
      if (input) {
        input.dataset.mode = mode;
      }
    },
    clearCell: (cell) => {
      const ref = claimCell(cell);
      if (ref) {
        commitCell(ref, ref.row, "");
      }
    },
    bindInput: (el) => {
      input = el;
      el.dataset.mode = mode;
      const stop = editor?.edit.bindInput(el);
      const end = el.value.length;
      const at = Math.min(caret ?? end, end);
      el.setSelectionRange(at, at);
      return () => {
        input = null;
        stop?.();
      };
    },
  };
}
