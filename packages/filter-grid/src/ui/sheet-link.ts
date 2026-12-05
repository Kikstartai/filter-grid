import type { GridCell } from "@ui-sdk/core";

import { createEmitter } from "../model/store.ts";
import type { GridRow, BaseFieldDef } from "../model/grid-def.ts";
import type { CellRef, Draft } from "../edit/draft-store.ts";

import type { SessionCore } from "../edit/session/session-core.ts";

export interface EditSheet {
  subscribe: (listener: () => void) => () => void;
  getActive: () => GridCell | null;
  getBounds: () => CellBounds | null;
  focusCell: (cell: GridCell, keepRange?: boolean) => void;
  selectRange: (anchor: GridCell, end: GridCell) => void;
  listRows: () => GridRow[];
  listFields: () => BaseFieldDef[];
  getCellElement: (cell: GridCell) => HTMLElement | null;
}

export interface CellBounds {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export interface FieldRef extends CellRef {
  fieldDef: BaseFieldDef;
  row: GridRow;
}

export interface SheetLink {
  attach: (sheet: EditSheet) => () => void;
  subscribeActive: (listener: () => void) => () => void;
  getActiveDraft: () => Draft | null;
  refOf: (cell: GridCell) => FieldRef | null;
  getCellElement: (ref: CellRef) => HTMLElement | null;
  focusElement: (cell: GridCell) => void;
  select: (cell: GridCell, keepRange?: boolean) => void;
  focus: (cell: GridCell, keepRange?: boolean) => void;
  focusGrid: () => void;
  selectRange: (anchor: GridCell, end: GridCell) => void;
  isRanged: () => boolean;
  moveBy: (from: GridCell, step: [number, number]) => GridCell;
  nextEditable: (from: GridCell, step: 1 | -1) => GridCell;
  reveal: (cells: CellRef[]) => void;
}

export function createSheetLink(core: SessionCore): SheetLink {
  const active = createEmitter();
  let sheet: EditSheet | null = null;

  const refOf = (cell: GridCell): FieldRef | null => {
    const row = sheet?.listRows()[cell.row];
    const field = sheet?.listFields()[cell.col];
    return row && field
      ? { id: core.keyOf(row), field: field.key, fieldDef: field, row }
      : null;
  };
  const cellOf = (ref: CellRef): GridCell | null => {
    const row = sheet
      ?.listRows()
      .findIndex((item) => core.keyOf(item) === ref.id);
    const col = sheet
      ?.listFields()
      .findIndex((field) => field.key === ref.field);
    return row !== undefined && col !== undefined && row >= 0 && col >= 0
      ? { row, col }
      : null;
  };
  const focusElement = (cell: GridCell) =>
    sheet?.getCellElement(cell)?.focus({ preventScroll: true });
  const select = (cell: GridCell, keepRange = false) =>
    sheet?.focusCell(cell, keepRange);
  const isRanged = (): boolean => {
    const bounds = sheet?.getBounds() ?? null;
    return (
      bounds !== null &&
      (bounds.top !== bounds.bottom || bounds.left !== bounds.right)
    );
  };
  const isCellEditable = (cell: GridCell): boolean => {
    const field = sheet?.listFields()[cell.col];
    return field !== undefined && core.isEditable(field);
  };

  return {
    attach: (next) => {
      sheet = next;
      const stop = next.subscribe(active.emit);
      active.emit();
      return () => {
        stop();
        if (sheet === next) {
          sheet = null;
        }
      };
    },
    subscribeActive: (listener) => {
      const stops = [
        active.add(listener),
        core.drafts.subscribe(listener),
        core.status.subscribe(listener),
      ];
      return () => stops.forEach((stop) => stop());
    },
    getActiveDraft: () => {
      const cell = sheet?.getActive();
      const ref = cell ? refOf(cell) : null;
      return ref ? core.drafts.getDraft(ref.id, ref.field) : null;
    },
    refOf,
    getCellElement: (ref) => {
      const cell = cellOf(ref);
      return cell ? (sheet?.getCellElement(cell) ?? null) : null;
    },
    focusElement,
    select,
    focus: (cell, keepRange = false) => {
      const current = sheet?.getActive();
      if (current && current.row === cell.row && current.col === cell.col) {
        focusElement(cell);
        return;
      }
      select(cell, keepRange);
    },
    focusGrid: () => {
      const cell = sheet?.getActive() ?? { row: 0, col: 0 };
      select(cell);
      focusElement(cell);
    },
    selectRange: (anchor, end) => sheet?.selectRange(anchor, end),
    isRanged,
    moveBy: (from, [rowStep, colStep]) => {
      const rowCount = sheet?.listRows().length ?? 0;
      const colCount = sheet?.listFields().length ?? 0;
      return {
        row: Math.min(Math.max(from.row + rowStep, 0), rowCount - 1),
        col: Math.min(Math.max(from.col + colStep, 0), colCount - 1),
      };
    },
    // Tab walks the editable cells in reading order and wraps to the next or previous row, inside the range when one is selected.
    nextEditable: (from, step) => {
      const rowCount = sheet?.listRows().length ?? 0;
      const colCount = sheet?.listFields().length ?? 0;
      const bounds = sheet?.getBounds() ?? null;
      const ranged = bounds !== null && isRanged();
      const box = ranged
        ? bounds
        : { top: 0, left: 0, bottom: rowCount - 1, right: colCount - 1 };
      const width = box.right - box.left + 1;
      const size = width * (box.bottom - box.top + 1);
      const start = (from.row - box.top) * width + (from.col - box.left);
      for (let moved = 1; moved <= size; moved++) {
        const at = start + moved * step;
        if (!ranged && (at < 0 || at >= size)) {
          break;
        }
        const wrapped = ((at % size) + size) % size;
        const cell = {
          row: box.top + Math.floor(wrapped / width),
          col: box.left + (wrapped % width),
        };
        if (isCellEditable(cell)) {
          return cell;
        }
      }
      return from;
    },
    reveal: (cells) => {
      for (const ref of cells) {
        const cell = cellOf(ref);
        if (cell) {
          select(cell);
          return;
        }
      }
    },
  };
}
