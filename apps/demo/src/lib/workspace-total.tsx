"use client";

import { useGridViewType } from "@kikstart/filter-grid-react";
import { TotalFooter } from "@kikstart/filter-grid-react/ui";

export function WorkspaceTotal() {
  if (useGridViewType() === "table") {
    return null;
  }
  return (
    <div className="workspace-total">
      <TotalFooter />
    </div>
  );
}
