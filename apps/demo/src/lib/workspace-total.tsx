"use client";

import { useGridView } from "@kikstart/filter-grid-react";
import { TotalFooter } from "@kikstart/filter-grid-react/ui";

export function WorkspaceTotal() {
  if (useGridView() === "grid") {
    return null;
  }
  return (
    <div className="workspace-total">
      <TotalFooter />
    </div>
  );
}
