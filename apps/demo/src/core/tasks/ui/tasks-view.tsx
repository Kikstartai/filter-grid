"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { useState, type ReactNode } from "react";

import { useGridView } from "@kikstart/filter-grid-react";
import { StatusBoard, type GridCells } from "@kikstart/filter-grid-react/ui";

import { DemoCardList } from "@/lib/demo-card-list";
import { DemoGrid } from "@/lib/demo-grid";
import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { TASK_TRANSITIONS, TASKS_GRID_DEF } from "../tasks-grid-def";

const BOARD_DETAIL_FIELDS = ["title", "assignee", "budget"];

interface TaskViewsProps {
  children: ReactNode;
  cells?: GridCells;
}

interface TasksViewProps {
  def?: BaseGridDef;
  cells?: GridCells;
}

interface TaskCardsProps {
  view: string;
  onNote: (note: string) => void;
  cells?: GridCells;
}

function TaskCards({ view, onNote, cells }: TaskCardsProps) {
  const features = createDemoRowFeatures(TASKS_GRID_DEF, "title", onNote);
  if (view === "list") {
    return (
      <DemoCardList
        {...features}
        titleField="number"
        badgeField="status"
        maxColumns={2}
        cells={cells}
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
  cells?: GridCells;
}

function TaskView({ view, cells }: TaskViewProps) {
  const [note, setNote] = useState("");
  return (
    <div className="demo-view">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      <TaskCards view={view} onNote={setNote} cells={cells} />
    </div>
  );
}

export function TaskViews({ children, cells }: TaskViewsProps) {
  const view = useGridView();
  if (view === "list" || view === "board") {
    return <TaskView key={view} view={view} cells={cells} />;
  }
  return children;
}

export function TasksView({ def = TASKS_GRID_DEF, cells }: TasksViewProps) {
  return (
    <TaskViews cells={cells}>
      <DemoGrid def={def} labelField="title" rowNumbers cells={cells} />
    </TaskViews>
  );
}
