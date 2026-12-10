"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { useState } from "react";

import { useGridLayout } from "@kikstart/filter-grid-react";
import { StatusBoard, type GridCells } from "@kikstart/filter-grid-react/ui";

import { CardDefProvider } from "@/lib/demo-card";
import { DemoCardList } from "@/lib/demo-card-list";
import { DemoGrid } from "@/lib/demo-grid";
import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { TASK_TRANSITIONS, TASKS_GRID_DEF } from "../tasks-grid-def";
import { TaskCard } from "./task-card";

interface TaskLayoutProps {
  def?: BaseGridDef;
  cells?: GridCells;
}

export function TaskCardList({ def = TASKS_GRID_DEF, cells }: TaskLayoutProps) {
  const [note, setNote] = useState("");
  const features = createDemoRowFeatures(TASKS_GRID_DEF, "title", setNote);
  return (
    <div className="demo-layout">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      <DemoCardList
        {...features}
        def={def}
        titleField="title"
        card={TaskCard}
        maxColumns={2}
        cells={cells}
      />
    </div>
  );
}

export function TaskBoard({ def = TASKS_GRID_DEF }: TaskLayoutProps) {
  const [note, setNote] = useState("");
  const features = createDemoRowFeatures(TASKS_GRID_DEF, "title", setNote);
  return (
    <div className="demo-layout">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      <CardDefProvider def={def}>
        <StatusBoard
          {...features}
          titleField="title"
          card={TaskCard}
          transitions={TASK_TRANSITIONS}
        />
      </CardDefProvider>
    </div>
  );
}

export function TasksLayouts() {
  const layout = useGridLayout();
  if (layout === "list") {
    return <TaskCardList />;
  }
  if (layout === "board") {
    return <TaskBoard />;
  }
  return <DemoGrid def={TASKS_GRID_DEF} labelField="title" rowNumbers />;
}
