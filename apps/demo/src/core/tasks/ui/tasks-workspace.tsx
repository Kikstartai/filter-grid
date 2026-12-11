import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { ByKikstart } from "@/lib/site-brand";
import { SkeletonHead, WorkspaceHead } from "@/lib/workspace-head";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { TASKS_GRID_DEF } from "../tasks-grid-def";
import { TasksQueryProvider } from "../tasks-provider";
import { TasksViewTypes } from "./tasks-view-types";

const TASKS_TITLE = "Tasks, in memory";

export function TasksWorkspace() {
  return (
    <div className="workspace" data-source="memory">
      <Suspense
        fallback={
          <>
            <SkeletonHead title={TASKS_TITLE} />
            <WorkspaceSkeleton
              def={TASKS_GRID_DEF}
              capabilities={listGridCapabilities(TASKS_GRID_DEF, true)}
            />
          </>
        }
      >
        <TasksQueryProvider>
          <WorkspaceHead title={TASKS_TITLE} />
          <WorkspaceParts>
            <TasksViewTypes />
          </WorkspaceParts>
        </TasksQueryProvider>
      </Suspense>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
