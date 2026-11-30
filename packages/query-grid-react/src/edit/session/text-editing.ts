import type { GridCell, InlineEdit } from "@ui-sdk/core";

import {
  createEmitter,
  fromEditKey,
  getField,
  toEditKey,
} from "@kikstart/query-grid";
import { formatCellText, parseCellText } from "@kikstart/query-grid/edit";

import type { SessionCore } from "./session-core.ts";
import type { SheetLink } from "./sheet-link.ts";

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

// The one cell being edited: which it is, the text it starts from, how it opens and ends, and the draft its text becomes.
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
  let pending: EditStart = { mode: "typing", caret: null };
  let mode: EditMode = "typing";
  let input: HTMLInputElement | null = null;

  const readEditing = () => editor?.readEditing() ?? null;
  const textOptions = () => {
    const { locale, currency } = core.settings().text;
    return { locale, currency };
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
      draft ? draft.value : core.baseValue(ref),
      textOptions(),
    );
  };

  const commitText = (id: string, text: string) => {
    const ref = fromEditKey(id);
    const field = getField(def, ref.field);
    if (!field) {
      return;
    }
    const parsed = parseCellText(field, text, textOptions());
    const expected = core.baseValue(ref);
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
      const ref = sheet.refOf(cell);
      if (!ref) {
        return false;
      }
      if (!core.isEditable(ref.fieldDef)) {
        core.refuse(ref, ref.fieldDef);
        return false;
      }
      core.clearNotice();
      pending = start;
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
      const ref = sheet.refOf(cell);
      if (!ref) {
        return;
      }
      if (!core.isEditable(ref.fieldDef)) {
        core.refuse(ref, ref.fieldDef);
        return;
      }
      core.clearNotice();
      commitText(toEditKey(ref.id, ref.field), "");
    },
    bindInput: (el) => {
      input = el;
      el.dataset.mode = mode;
      const stop = editor?.edit.bindInput(el);
      const end = el.value.length;
      const at = Math.min(pending.caret ?? end, end);
      el.setSelectionRange(at, at);
      return () => {
        input = null;
        stop?.();
      };
    },
  };
}
