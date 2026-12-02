import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { ByKikstart, SiteBrand } from "@/lib/site-brand";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import {
  TASK_COUNT,
  TASK_FACET_FIELDS,
  TASK_FILTER_FIELDS,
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
        {TASK_COUNT} rows held in the browser. No index is involved, so every
        declared filter and sort is available in any combination, and filtering,
        sorting, counting and totalling run in JavaScript.
      </p>
      <Suspense
        fallback={
          <WorkspaceSkeleton
            def={TASKS_GRID_DEF}
            capabilities={listGridCapabilities(TASKS_GRID_DEF, true)}
            fields={TASK_FILTER_FIELDS}
          />
        }
      >
        <TasksQueryProvider>
          <WorkspaceParts
            facetFields={TASK_FACET_FIELDS}
            filterFields={TASK_FILTER_FIELDS}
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
