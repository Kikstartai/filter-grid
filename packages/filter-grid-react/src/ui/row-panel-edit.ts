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

export interface RowPanelEditing {
  Actions: (props: PanelEditActionsProps) => ReactNode;
  Notes: ((props: PanelEditActionsProps) => ReactNode) | null;
  FieldRow: ((props: PanelFieldRowProps) => ReactNode) | null;
  onKeyDown: ((event: ReactKeyboardEvent<HTMLElement>) => void) | null;
}

export const RowPanelEditContext = createContext<RowPanelEditing | null>(null);
