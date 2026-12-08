import { createContext } from "react";

import type { RowEdit } from "@kikstart/filter-grid/edit";

export type PanelEditMode = "read" | "opening" | "failed";

export interface PanelEditState {
  session: RowEdit | null;
  mode: PanelEditMode;
  start: (key: string) => void;
  preload: () => void;
}

export const PanelEditStateContext = createContext<PanelEditState | null>(null);
