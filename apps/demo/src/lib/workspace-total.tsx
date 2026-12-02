"use client";

import { useGridLayout } from "@kikstart/filter-grid-react";
import { TotalFooter } from "@kikstart/filter-grid-react/ui";

export function WorkspaceTotal() {
  if (useGridLayout() === "table") {
    return null;
  }
  return (
    <div className="workspace-total">
      <TotalFooter />
    </div>
  );
}
