"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { useState, type ReactNode } from "react";

import { useGridDisplay } from "@kikstart/filter-grid-react";
import { StatusBoard, type GridCells } from "@kikstart/filter-grid-react/ui";

import { CardDefProvider } from "@/lib/demo-card";
import { DemoCardList } from "@/lib/demo-card-list";
import { DemoGrid } from "@/lib/demo-grid";
import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { TASK_TRANSITIONS, TASKS_GRID_DEF } from "../tasks-grid-def";
import { TaskCard } from "./task-card";

interface TaskLayoutsProps {
  children: ReactNode;
  def?: BaseGridDef;
  cells?: GridCells;
}

interface TasksLayoutsProps {
  def?: BaseGridDef;
  cells?: GridCells;
}

interface TaskCardsProps {
  def: BaseGridDef;
  layout: string;
  onNote: (note: string) => void;
  cells?: GridCells;
}

function TaskCards({ def, layout, onNote, cells }: TaskCardsProps) {
  const features = createDemoRowFeatures(TASKS_GRID_DEF, "title", onNote);
  if (layout === "list") {
    return (
      <DemoCardList
        {...features}
        def={def}
        titleField="title"
        card={TaskCard}
        maxColumns={2}
        cells={cells}
      />
    );
  }
  return (
    <CardDefProvider def={def}>
      <StatusBoard
        {...features}
        titleField="title"
        card={TaskCard}
        transitions={TASK_TRANSITIONS}
      />
    </CardDefProvider>
  );
}

interface TaskLayoutProps {
  def: BaseGridDef;
  layout: string;
  cells?: GridCells;
}

function TaskLayout({ def, layout, cells }: TaskLayoutProps) {
  const [note, setNote] = useState("");
  return (
    <div className="demo-layout">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      <TaskCards def={def} layout={layout} onNote={setNote} cells={cells} />
    </div>
  );
}

export function TaskLayouts({
  children,
  def = TASKS_GRID_DEF,
  cells,
}: TaskLayoutsProps) {
  const layout = useGridDisplay();
  if (layout === "list" || layout === "board") {
    return <TaskLayout key={layout} def={def} layout={layout} cells={cells} />;
  }
  return children;
}

export function TasksLayouts({
  def = TASKS_GRID_DEF,
  cells,
}: TasksLayoutsProps) {
  return (
    <TaskLayouts def={def} cells={cells}>
      <DemoGrid def={def} labelField="title" rowNumbers cells={cells} />
    </TaskLayouts>
  );
}
