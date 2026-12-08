import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { ByKikstart } from "@/lib/site-brand";
import { SkeletonHead, WorkspaceHead } from "@/lib/workspace-head";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { TASK_COUNT, TASKS_GRID_DEF } from "../tasks-grid-def";
import { TasksQueryProvider } from "../tasks-provider";
import { TasksLayouts } from "./tasks-layouts";

const TASKS_TITLE = "Tasks, in memory";

function TasksNote() {
  return (
    <p className="workspace-note">
      {TASK_COUNT} rows held in the browser. A client grid is given its rows, so
      every filter and sort runs in any combination, and filtering, sorting,
      counting and totalling run in JavaScript.
    </p>
  );
}

export function TasksWorkspace() {
  return (
    <div className="workspace" data-source="memory">
      <Suspense
        fallback={
          <>
            <SkeletonHead title={TASKS_TITLE} />
            <TasksNote />
            <WorkspaceSkeleton
              def={TASKS_GRID_DEF}
              capabilities={listGridCapabilities(TASKS_GRID_DEF, true)}
            />
          </>
        }
      >
        <TasksQueryProvider>
          <WorkspaceHead title={TASKS_TITLE} />
          <TasksNote />
          <WorkspaceParts>
            <TasksLayouts />
          </WorkspaceParts>
        </TasksQueryProvider>
      </Suspense>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
