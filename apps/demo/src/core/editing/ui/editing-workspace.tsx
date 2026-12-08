import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";
import type { LayoutOption } from "@kikstart/filter-grid-react/ui";

import { ByKikstart, SiteBrand } from "@/lib/site-brand";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import {
  EDITING_FACET_FIELDS,
  EDITING_GRID_DEF,
  EDITING_ROW_COUNT,
} from "../editing-grid-def";
import { EditingQueryProvider } from "../editing-provider";
import { EditingLayouts } from "./editing-layouts";

const EDITING_LAYOUTS: LayoutOption[] = [
  { layout: "table", label: "Table" },
  { layout: "list", label: "List" },
];

export function EditingWorkspace() {
  return (
    <div className="workspace" data-source="memory">
      <header className="workspace-head">
        <SiteBrand />
        <h1>Editing, in memory</h1>
      </header>
      <p className="workspace-note">
        {EDITING_ROW_COUNT} rows held in the browser. Press Edit, change cells
        like a spreadsheet, then Save or Cancel: edits are drafts until Save
        sends them all at once. Click a task&apos;s title to open it in the row
        panel, where Edit changes that one row, in the table or the list. Text
        fields edit today; the other types are declared editable and stay
        read-only until their editors arrive.
      </p>
      <Suspense
        fallback={
          <WorkspaceSkeleton
            def={EDITING_GRID_DEF}
            capabilities={listGridCapabilities(EDITING_GRID_DEF, true)}
          />
        }
      >
        <EditingQueryProvider>
          <WorkspaceParts
            gridTools={false}
            facetFields={EDITING_FACET_FIELDS}
            layouts={EDITING_LAYOUTS}
            phoneLayout={null}
          >
            <EditingLayouts />
          </WorkspaceParts>
        </EditingQueryProvider>
      </Suspense>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
