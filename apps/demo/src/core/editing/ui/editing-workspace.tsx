import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";
import type { ViewTypeOption } from "@kikstart/filter-grid-react/ui";

import { ByKikstart } from "@/lib/site-brand";
import { SkeletonHead, WorkspaceHead } from "@/lib/workspace-head";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { EDITING_GRID_DEF } from "../editing-grid-def";
import { EditingQueryProvider } from "../editing-provider";
import { EditingViewTypes } from "./editing-view-types";

const EDITING_VIEW_TYPES: ViewTypeOption[] = [
  { viewType: "table", label: "Table" },
  { viewType: "list", label: "List" },
];

const EDITING_TITLE = "Editing, in memory";

export function EditingWorkspace() {
  return (
    <div className="workspace" data-source="memory">
      <Suspense
        fallback={
          <>
            <SkeletonHead title={EDITING_TITLE} />
            <WorkspaceSkeleton
              def={EDITING_GRID_DEF}
              capabilities={listGridCapabilities(EDITING_GRID_DEF, true)}
            />
          </>
        }
      >
        <EditingQueryProvider>
          <WorkspaceHead title={EDITING_TITLE} />
          <WorkspaceParts
            gridTools={false}
            viewTypes={EDITING_VIEW_TYPES}
            phoneViewType={null}
          >
            <EditingViewTypes />
          </WorkspaceParts>
        </EditingQueryProvider>
      </Suspense>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
