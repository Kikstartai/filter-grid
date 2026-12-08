import { createContext, use } from "react";

import type { RowEdit } from "@kikstart/filter-grid/edit";

export type PanelEditMode = "read" | "opening" | "failed";

export interface PanelEditState {
  session: RowEdit | null;
  mode: PanelEditMode;
  start: (key: string) => void;
  preload: () => void;
}

export const PanelEditStateContext = createContext<PanelEditState | null>(null);

export function useRowEditSession(): RowEdit {
  const session = use(PanelEditStateContext)?.session ?? null;
  if (session === null) {
    throw new Error(
      "The panel's editing parts render only inside an EditableRowPanel with a session.",
    );
  }
  return session;
}
