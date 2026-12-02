"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { useState, type ReactNode } from "react";

import { useGridLayout } from "@kikstart/filter-grid-react";
import { StatusBoard, type GridCells } from "@kikstart/filter-grid-react/ui";

import { DemoCardList } from "@/lib/demo-card-list";
import { DemoGrid } from "@/lib/demo-grid";
import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { TASK_TRANSITIONS, TASKS_GRID_DEF } from "../tasks-grid-def";

const BOARD_DETAIL_FIELDS = ["title", "assignee", "budget"];

interface TaskLayoutsProps {
  children: ReactNode;
  cells?: GridCells;
}

interface TasksLayoutsProps {
  def?: BaseGridDef;
  cells?: GridCells;
}

interface TaskCardsProps {
  layout: string;
  onNote: (note: string) => void;
  cells?: GridCells;
}

function TaskCards({ layout, onNote, cells }: TaskCardsProps) {
  const features = createDemoRowFeatures(TASKS_GRID_DEF, "title", onNote);
  if (layout === "list") {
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

interface TaskLayoutProps {
  layout: string;
  cells?: GridCells;
}

function TaskLayout({ layout, cells }: TaskLayoutProps) {
  const [note, setNote] = useState("");
  return (
    <div className="demo-layout">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      <TaskCards layout={layout} onNote={setNote} cells={cells} />
    </div>
  );
}

export function TaskLayouts({ children, cells }: TaskLayoutsProps) {
  const layout = useGridLayout();
  if (layout === "list" || layout === "board") {
    return <TaskLayout key={layout} layout={layout} cells={cells} />;
  }
  return children;
}

export function TasksLayouts({
  def = TASKS_GRID_DEF,
  cells,
}: TasksLayoutsProps) {
  return (
    <TaskLayouts cells={cells}>
      <DemoGrid def={def} labelField="title" rowNumbers cells={cells} />
    </TaskLayouts>
  );
}
