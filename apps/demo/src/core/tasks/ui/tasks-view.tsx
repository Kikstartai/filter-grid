"use client";

import { useState, type ReactNode } from "react";

import { useGridView } from "@kikstart/query-grid-react";
import type { GridDef } from "@kikstart/query-grid-react/components";
import { StatusBoard } from "@kikstart/query-grid-react/ui";

import { DemoCardList } from "@/lib/demo-card-list";
import { DemoGrid } from "@/lib/demo-grid";
import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { TASK_TRANSITIONS, TASKS_GRID_DEF } from "../tasks-grid-def";

const BOARD_DETAIL_FIELDS = ["title", "assignee", "budget"];

interface TaskViewsProps {
  children: ReactNode;
}

interface TasksViewProps {
  def?: GridDef;
}

interface TaskCardsProps {
  view: string;
  onNote: (note: string) => void;
}

function TaskCards({ view, onNote }: TaskCardsProps) {
  const features = createDemoRowFeatures(TASKS_GRID_DEF, "title", onNote);
  if (view === "list") {
    return (
      <DemoCardList
        {...features}
        titleField="number"
        badgeField="status"
        maxColumns={2}
      />
    );
  }
  return (
    <StatusBoard
      {...features}
      titleField="number"
      detailFields={BOARD_DETAIL_FIELDS}
      transitions={TASK_TRANSITIONS}
    />
  );
}

interface TaskViewProps {
  view: string;
}

function TaskView({ view }: TaskViewProps) {
  const [note, setNote] = useState("");
  return (
    <div className="demo-view">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      <TaskCards view={view} onNote={setNote} />
    </div>
  );
}

export function TaskViews({ children }: TaskViewsProps) {
  const view = useGridView();
  if (view === "list" || view === "board") {
    return <TaskView key={view} view={view} />;
  }
  return children;
}

export function TasksView({ def = TASKS_GRID_DEF }: TasksViewProps) {
  return (
    <TaskViews>
      <DemoGrid def={def} labelField="title" rowNumbers />
    </TaskViews>
  );
}
