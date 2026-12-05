import type { EditSheet } from "@kikstart/filter-grid/ui";
import type { GridCell } from "@ui-sdk/core";
import { createContext, type ReactNode } from "react";

import type { GridRow, BaseFieldDef } from "@kikstart/filter-grid";

export type EditMark = "changed" | "invalid" | "refused" | "conflict";

export interface EditCellView {
  mark: EditMark | null;
  readOnly: boolean;
  reason: string | null;
  describedBy: string | null;
  text: string | null;
  editing: boolean;
}

export interface EditRowView {
  row: GridRow;
  unmatched: string | null;
  cells: Record<string, EditCellView>;
}

export interface EditRowProps {
  row: GridRow;
  index: number;
  children: (view: EditRowView) => ReactNode;
}

export interface EditorProps {
  row: GridRow;
  index: number;
  field: BaseFieldDef;
}

// What the grid's own parts read in Edit mode: they draw what a row's view says and hand cell keys and double clicks over first.
export interface GridEditing {
  Row: (props: EditRowProps) => ReactNode;
  Editor: (props: EditorProps) => ReactNode;
  readOnly: Record<string, string>;
  attachSheet: (sheet: EditSheet) => () => void;
  onCellKeyDown: (event: KeyboardEvent, cell: GridCell) => boolean;
  onCellDoubleClick: (event: MouseEvent, cell: GridCell) => void;
}

export const GridEditContext = createContext<GridEditing | null>(null);
