"use client";

import { useGridView } from "@kikstart/query-grid-react";
import { TotalFooter } from "@kikstart/query-grid-react/ui";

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
