import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { ByKikstart, SiteBrand } from "@/lib/site-brand";
import { GridTools } from "@/lib/demo-grid";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import {
  TASK_COUNT,
  MEMORY_FACET_FIELDS,
  TASKS_GRID_DEF,
} from "../tasks-grid-def";
import { TasksQueryProvider } from "../tasks-provider";
import { TasksLayouts } from "./tasks-layouts";

export function TasksWorkspace() {
  return (
    <div className="workspace" data-source="memory">
      <header className="workspace-head">
        <SiteBrand />
        <h1>Tasks, in memory</h1>
      </header>
      <p className="workspace-note">
        {TASK_COUNT} rows held in the browser. A client grid is given its rows,
        so every filter and sort runs in any combination, and filtering,
        sorting, counting and totalling run in JavaScript.
      </p>
      <Suspense
        fallback={
          <WorkspaceSkeleton
            def={TASKS_GRID_DEF}
            capabilities={listGridCapabilities(TASKS_GRID_DEF, true)}
          />
        }
      >
        <TasksQueryProvider>
          <WorkspaceParts
            facetFields={MEMORY_FACET_FIELDS}
            tools={<GridTools />}
          >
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
