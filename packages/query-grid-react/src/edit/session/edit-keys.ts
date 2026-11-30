import type { GridCell } from "@ui-sdk/core";

import type { Saving } from "./saving.ts";
import type { SessionCore } from "./session-core.ts";
import type { SheetLink } from "./sheet-link.ts";
import type { TextEditing } from "./text-editing.ts";

export interface EditKeysDeps {
  sheet: SheetLink;
  text: TextEditing;
  saving: Saving;
}

// One set of keys for the grid in Edit mode, on a selected cell and while editing; the grid gets every key first handed here and keeps the ones this leaves.
export interface EditKeys {
  onCellKeyDown: (event: KeyboardEvent, cell: GridCell) => boolean;
  onCellDoubleClick: (event: MouseEvent, cell: GridCell) => void;
  attachBar: (bar: HTMLElement | null) => void;
}

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

function isPlainKey(event: KeyboardEvent): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey;
}

function isCommand(event: KeyboardEvent, key: string): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    event.key.toLowerCase() === key
  );
}

// A double click starts with the caret where it landed, read from the cell's text before the input replaces it.
function readCaretAt(event: MouseEvent): number | null {
  if (typeof document === "undefined") {
    return null;
  }
  const position =
    "caretPositionFromPoint" in document
      ? document.caretPositionFromPoint(event.clientX, event.clientY)
      : null;
  return position?.offset ?? null;
}

export function createEditKeys(
  core: SessionCore,
  { sheet, text, saving }: EditKeysDeps,
): EditKeys {
  const { drafts } = core;
  let bar: HTMLElement | null = null;
  const focusBar = () =>
    bar
      ?.querySelector<HTMLElement>("[data-edit-problems], [data-edit-save]")
      ?.focus();

  const onSelectedKey = (event: KeyboardEvent, cell: GridCell): boolean => {
    if (isCommand(event, "s")) {
      event.preventDefault();
      void saving.save();
      return true;
    }
    const redo =
      isCommand(event, "y") || (isCommand(event, "z") && event.shiftKey);
    if (redo) {
      event.preventDefault();
      sheet.reveal(drafts.redo());
      return true;
    }
    if (isCommand(event, "z")) {
      event.preventDefault();
      sheet.reveal(drafts.undo());
      return true;
    }
    if (event.key === "F6") {
      event.preventDefault();
      focusBar();
      return true;
    }
    if (event.key === "ContextMenu" || event.key === "F10") {
      return false;
    }
    if (!isPlainKey(event)) {
      return false;
    }
    switch (event.key) {
      case "Enter":
        event.preventDefault();
        if (!event.shiftKey) {
          text.start(cell, { mode: "caret", caret: null }, event);
        }
        return true;
      case "F2":
        event.preventDefault();
        text.start(cell, { mode: "caret", caret: null }, event);
        return true;
      case "Delete":
        event.preventDefault();
        text.clearCell(cell);
        return true;
      case "Backspace":
        event.preventDefault();
        text.start(cell, { mode: "typing", caret: null }, event, "");
        return true;
      case "Tab":
        event.preventDefault();
        core.clearNotice();
        sheet.select(
          sheet.nextEditable(cell, event.shiftKey ? -1 : 1),
          sheet.isRanged(),
        );
        return true;
      case "Escape":
        event.preventDefault();
        core.clearNotice();
        return true;
    }
    if (event.key.length === 1) {
      event.preventDefault();
      text.start(cell, { mode: "typing", caret: null }, event, event.key);
      return true;
    }
    core.clearNotice();
    return false;
  };

  const finishAndMove = (
    cell: GridCell,
    target: GridCell,
    keepRange = false,
  ) => {
    text.end();
    sheet.focus(target, keepRange);
    if (target.row === cell.row && target.col === cell.col) {
      sheet.focusElement(cell);
    }
  };

  const onEditingKey = (event: KeyboardEvent, cell: GridCell): boolean => {
    if (isCommand(event, "s")) {
      event.preventDefault();
      text.end();
      sheet.focus(cell);
      void saving.save();
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      text.cancel();
      sheet.focusElement(cell);
      return true;
    }
    if (event.key === "F2") {
      event.preventDefault();
      text.toggleMode();
      return true;
    }
    if (event.key === "F6") {
      event.preventDefault();
      text.end();
      focusBar();
      return true;
    }
    if (event.key === "Tab" && isPlainKey(event)) {
      event.preventDefault();
      finishAndMove(
        cell,
        sheet.nextEditable(cell, event.shiftKey ? -1 : 1),
        sheet.isRanged(),
      );
      return true;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (isPlainKey(event)) {
        finishAndMove(
          cell,
          sheet.moveBy(cell, event.shiftKey ? [-1, 0] : [1, 0]),
        );
      }
      return true;
    }
    const arrow = ARROWS[event.key];
    if (arrow && text.getMode() === "typing" && isPlainKey(event)) {
      event.preventDefault();
      const flip = text.isRightToLeft() ? -1 : 1;
      const target = sheet.moveBy(cell, [arrow[0], arrow[1] * flip]);
      text.end();
      if (event.shiftKey) {
        sheet.focusElement(cell);
        sheet.selectRange(cell, target);
        return true;
      }
      sheet.focus(target);
      return true;
    }
    return true;
  };

  return {
    // While a save is in flight the cells take no keys: a draft made then would be dropped when the save lands.
    onCellKeyDown: (event, cell) => {
      if (core.status.get().saving) {
        event.preventDefault();
        return true;
      }
      return text.isEditing()
        ? onEditingKey(event, cell)
        : onSelectedKey(event, cell);
    },
    onCellDoubleClick: (event, cell) => {
      if (text.isEditing() || core.status.get().saving) {
        return;
      }
      const caret = readCaretAt(event);
      if (text.start(cell, { mode: "caret", caret }, event)) {
        event.preventDefault();
      }
    },
    attachBar: (next) => {
      bar = next;
    },
  };
}
