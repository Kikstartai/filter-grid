"use client";

import { useGridDisplay } from "@kikstart/filter-grid-react";
import { TotalFooter } from "@kikstart/filter-grid-react/ui";

export function WorkspaceTotal() {
  if (useGridDisplay() === "table") {
    return null;
  }
  return (
    <div className="workspace-total">
      <TotalFooter />
    </div>
  );
}
