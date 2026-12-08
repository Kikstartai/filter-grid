import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import type { RowEdit } from "@kikstart/filter-grid/edit";

// Ctrl+Enter saves; Escape that no field took asks before discarding, so the panel never closes from under its drafts.
export function onPanelKeyDown(
  session: RowEdit,
  event: ReactKeyboardEvent<HTMLElement>,
): void {
  const inDialog = (event.target as Element).closest(
    "[role=alertdialog], [role=dialog]",
  );
  if (event.defaultPrevented || inDialog) {
    return;
  }
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    void session.save();
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    session.requestCancel();
  }
}
