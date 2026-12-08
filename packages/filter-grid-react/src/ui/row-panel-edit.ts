import {
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";

import type {
  BaseFieldDef,
  GridRow,
  OpenRowState,
} from "@kikstart/filter-grid";

export interface PanelEditActionsProps {
  open: OpenRowState;
}

export interface PanelFieldRowProps {
  row: GridRow;
  field: BaseFieldDef;
  children: ReactNode;
}

// What the read panel draws when an editable panel is placed above it: the header's edit actions, the notes, and each field while its row is edited.
export interface RowPanelEditing {
  Actions: (props: PanelEditActionsProps) => ReactNode;
  Notes: ((props: PanelEditActionsProps) => ReactNode) | null;
  FieldRow: ((props: PanelFieldRowProps) => ReactNode) | null;
  onKeyDown: ((event: ReactKeyboardEvent<HTMLElement>) => void) | null;
}

export const RowPanelEditContext = createContext<RowPanelEditing | null>(null);
